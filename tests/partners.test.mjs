/* The marketing partner programme (2.12.0), over real HTTP against a real
   MongoDB.

   A marketer registers (details, e-mail code, "Marketer"), fills in their
   profile and waits; the Super Admin approves them and they get a code. A
   pharmacy registers with the code from a WhatsApp link and starts its
   trial. Its first payment earns the partner 10% (Bronze), on hold for 14
   days; a second payment earns nothing more. Past the hold the partner asks
   for their whole balance; finance approves it and records the bank's
   reference. A refund after that is owed back. A refund before payout
   cancels the commission. An open risk review holds every payout. Leads,
   follow-ups, the policy, resources and the leaderboard work on the same
   records. */

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client, SUPER_ADMIN, TEST_PASSWORD, codeFor, startServer } from './support/server.mjs';

const skip = process.env.KSF_TEST_DATABASE !== 'yes' ? 'no MongoDB: set TEST_MONGODB_URI to run the API suites' : false;

describe('the partner programme rules', () => {
  it('picks the tier by the month’s paid conversions, and the highest bonus reached', async () => {
    const { DEFAULT_POLICY, tierFor, rateFor, bonusFor, nextBonus, commissionOn, policyProblem } = await import('../backend/src/domain/partners.ts');
    assert.equal(tierFor(DEFAULT_POLICY, 1).name, 'Bronze');
    assert.equal(tierFor(DEFAULT_POLICY, 5).name, 'Bronze');
    assert.equal(tierFor(DEFAULT_POLICY, 6).name, 'Silver');
    assert.equal(tierFor(DEFAULT_POLICY, 16).name, 'Gold');
    assert.equal(tierFor(DEFAULT_POLICY, 31).name, 'Platinum');
    assert.deepEqual(rateFor(DEFAULT_POLICY, 7, 0), { rate: 12, tier: 'Silver' });
    assert.deepEqual(rateFor(DEFAULT_POLICY, 7, 20), { rate: 20, tier: 'Own rate' });
    assert.equal(bonusFor(DEFAULT_POLICY, 9), 0);
    assert.equal(bonusFor(DEFAULT_POLICY, 26), 300_000);
    assert.equal(bonusFor(DEFAULT_POLICY, 140), 1_500_000);
    assert.deepEqual(nextBonus(DEFAULT_POLICY, 6), { conversions: 10, amount_paisa: 100_000, toGo: 4 });
    assert.equal(commissionOn(390_000, 10), 39_000);
    assert.equal(commissionOn(130_005, 12), 15_601);
    assert.equal(policyProblem(DEFAULT_POLICY), null);
    const falling = structuredClone(DEFAULT_POLICY);
    falling.tiers[2].rate = 11;
    assert.match(policyProblem(falling), /non-decreasing/);
  });

  it('shows a partner only the last digits of an account, and others by a short name', async () => {
    const { maskAccount, shortPartnerName, monthBounds, monthOf } = await import('../backend/src/domain/partners.ts');
    assert.equal(maskAccount({ kind: 'bank', bank_name: 'UBL', account: 'PK36UNIL0109000212345678' }), 'UBL •••• 5678');
    assert.equal(maskAccount({ kind: 'easypaisa', bank_name: null, account: '03451231132' }), 'Easypaisa •••• 1132');
    assert.equal(shortPartnerName('Hira Malik'), 'Hira M.');
    assert.equal(shortPartnerName('Usman'), 'Usman');
    /* 1 a.m. on the 1st in Karachi is still that month. */
    assert.equal(monthOf('2026-11-30T20:30:00.000Z'), '2026-12');
    assert.deepEqual(monthBounds('2026-12'), { from: '2026-11-30T19:00:00.000Z', to: '2026-12-31T19:00:00.000Z' });
  });
});

describe('marketing partners, from sign-up to payout', { skip }, () => {
  let server;
  let col;
  let admin;
  let marketer;
  const state = {};

  /** Details and the e-mail code; the account type is the caller's next step. */
  async function startAndVerify(client, { first, email, mobile = '0300 1234567', ref, source, campaign }) {
    await client.post('/api/v1/register/start', { firstName: first, lastName: 'Test', email, password: TEST_PASSWORD, mobile, referralCode: ref, source, campaign });
    return client.post('/api/v1/register/verify-email', { code: await codeFor(client, email) }, 200);
  }

  async function registerPharmacyWith(first, email, options = {}) {
    const client = new Client(server.base);
    await startAndVerify(client, { first, email, ...options });
    const reply = await client.post('/api/v1/register/account-type', { accountType: 'pharmacy' }, 201);
    client.token = reply.accessToken;
    return { client, pharmacyId: reply.data.pharmacyId };
  }

  async function pay(pharmacyId, reference, amountPaisa = 390_000) {
    return (await admin.post(`/api/v1/platform/pharmacies/${pharmacyId}/payments`, { amountPaisa, method: 'cash', reference, planKey: 'monthly' }, 201)).data;
  }

  /** Every commission past its hold, as if 14 days had gone by. */
  const releaseAll = () => col.partnerCommissions().updateMany({ status: 'pending' }, { $set: { release_at: new Date(Date.now() - 1000).toISOString() } });

  before(async () => {
    server = await startServer();
    ({ col } = await import('../backend/src/db/mongo.ts'));
    admin = new Client(server.base);
    await admin.signIn(SUPER_ADMIN.email, SUPER_ADMIN.password);
    marketer = new Client(server.base);
  });
  after(async () => { await server?.stop(); });

  it('asks for the account type after the e-mail code, then opens a marketer account that waits for a profile', async () => {
    const verified = await startAndVerify(marketer, { first: 'Ali', email: 'ali@partners.test', mobile: '0321 5550101' });
    assert.equal(verified.data.step, 3);
    assert.equal(verified.data.emailVerified, true);
    assert.equal((await marketer.get('/api/v1/register/state')).data.step, 3);

    await marketer.post('/api/v1/register/account-type', { accountType: 'landlord' }, 400);
    const reply = await marketer.post('/api/v1/register/account-type', { accountType: 'marketer' }, 201);
    marketer.token = reply.accessToken;
    assert.equal(reply.data.accountType, 'marketer');
    assert.equal(reply.user.isMarketer, true);
    assert.equal(reply.user.pharmacyId, null);
    assert.equal(reply.user.roleName, 'Marketing partner');

    const me = await marketer.get('/api/v1/partner/me');
    assert.equal(me.data.status, 'profile');
    assert.equal(me.data.code, null);
    /* Nothing but the profile until KSF approves it; never a pharmacy's or the platform's screens. */
    await marketer.get('/api/v1/partner/overview', 403);
    await marketer.get('/api/v1/dashboard', 403);
    await marketer.get('/api/v1/platform/marketing/overview', 403);
    const boot = await marketer.get('/api/v1/bootstrap');
    assert.equal(boot.partner, true);
    assert.equal(boot.platform, false);

    /* Signing in again lands in the same account. */
    const again = new Client(server.base);
    const signedIn = await again.signIn('ali@partners.test', TEST_PASSWORD);
    assert.equal(signedIn.user.isMarketer, true);
  });

  it('takes the profile with a payout destination and sends it to the Super Admin', async () => {
    const profile = {
      phone: '0321 5550101', city: 'Lahore', territory: 'Lahore — Gulberg and Model Town', cnic: '35202-1234567-1',
      payout: { kind: 'bank', bankName: 'UBL', title: 'Ali Test', account: 'PK36UNIL0109000212345678' }, agree: true
    };
    const missingTerritory = await marketer.call('PUT', '/api/v1/partner/profile', { ...profile, territory: '' });
    assert.equal(missingTerritory.status, 400);
    assert.equal(missingTerritory.body.field, 'territory');
    assert.equal((await marketer.call('PUT', '/api/v1/partner/profile', { ...profile, agree: false })).status, 400);
    assert.equal((await marketer.call('PUT', '/api/v1/partner/profile', { ...profile, payout: { ...profile.payout, account: '12' } })).status, 400);

    const sent = await marketer.expect(200, 'PUT', '/api/v1/partner/profile', profile);
    assert.equal(sent.data.status, 'pending');
    assert.equal(sent.data.payoutMethods[0].destination, 'UBL •••• 5678');
    assert.equal(JSON.stringify(sent).includes('PK36UNIL0109000212345678'), false, 'the partner is never sent the whole account number back');

    const list = await admin.get('/api/v1/platform/marketing/partners');
    const row = list.data.find((partner) => partner.email === 'ali@partners.test');
    assert.equal(row.status, 'pending');
    state.partnerId = row.id;
    const notices = await admin.get('/api/v1/platform/notifications');
    assert.ok((notices.data ?? []).some((notice) => /waiting for approval: Ali Test/.test(notice.title)));
  });

  it('approves the partner with a code of their own, unique across partners and pharmacies', async () => {
    const approved = await admin.post(`/api/v1/platform/marketing/partners/${state.partnerId}/approve`, { monthlyTarget: 10 });
    assert.equal(approved.data.status, 'active');
    assert.match(approved.data.code, /^KSF-ALI\d{2,4}$/);
    state.code = approved.data.code;
    await admin.post(`/api/v1/platform/marketing/partners/${state.partnerId}/approve`, {}, 409);

    const me = await marketer.get('/api/v1/partner/me');
    assert.equal(me.data.status, 'active');
    assert.equal(me.data.link.endsWith(`/register?ref=${state.code}`), true);
    assert.equal(me.stats.nextRate, 10);
    assert.equal((await marketer.get('/api/v1/partner/notifications')).data[0].title, 'Welcome to the KSF partner programme');

    /* Super Admin-added partners: name and territory first; a code nobody has. */
    const add = { name: 'Hira Malik', territory: 'Karachi — Clifton', email: 'hira@partners.test', password: TEST_PASSWORD, monthlyTarget: 12 };
    const noTerritory = await admin.call('POST', '/api/v1/platform/marketing/partners', { ...add, territory: '' });
    assert.equal(noTerritory.status, 400);
    assert.equal(noTerritory.body.message, 'Name and territory are required.');
    const duplicate = await admin.call('POST', '/api/v1/platform/marketing/partners', { ...add, code: state.code });
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.body.message, /Duplicate referral code/);
    const hira = await admin.post('/api/v1/platform/marketing/partners', { ...add, code: 'ksf-hira12' }, 201);
    assert.equal(hira.data.code, 'KSF-HIRA12');
    state.hiraId = hira.data.id;
    const hiraClient = new Client(server.base);
    const signedIn = await hiraClient.signIn('hira@partners.test', TEST_PASSWORD);
    assert.equal(signedIn.user.mustChangePassword, true);
    state.hira = hiraClient;
  });

  it('credits a pharmacy that registers with the code to the partner, with the link’s source and campaign', async () => {
    const check = await new Client(server.base).get(`/api/v1/public/referral/${state.code}`);
    assert.equal(check.kind, 'partner');
    assert.equal(check.partnerName, 'Ali T.');

    const shifa = await registerPharmacyWith('Shifa', 'shifa@partners.test', { mobile: '0333 7771234', ref: state.code, source: 'whatsapp', campaign: 'eid-offer' });
    state.shifa = shifa.pharmacyId;
    const pharmacy = await col.pharmacies().findOne({ _id: shifa.pharmacyId });
    assert.equal(pharmacy.partner_id, state.partnerId);
    assert.equal(pharmacy.partner_source, 'whatsapp');
    assert.equal(pharmacy.partner_campaign, 'eid-offer');

    /* A code typed by hand is "manual"; the partner's own e-mail never counts. */
    const noor = await registerPharmacyWith('Noor', 'noor@partners.test', { mobile: '0333 7779999', ref: state.code.toLowerCase() });
    state.noor = noor.pharmacyId;
    assert.equal((await col.pharmacies().findOne({ _id: noor.pharmacyId })).partner_source, 'manual');
    const self = new Client(server.base);
    await self.post('/api/v1/register/start', { firstName: 'Ali', lastName: 'Again', email: 'ali.shop@partners.test', password: TEST_PASSWORD, mobile: '0321 5550101', referralCode: state.code });
    const selfState = await self.get('/api/v1/register/state');
    assert.equal(selfState.data.partner, null, 'the partner’s own phone number is a self-referral');

    const overview = await marketer.get('/api/v1/partner/overview');
    assert.equal(overview.kpis.registrations, 2);
    assert.equal(overview.kpis.trials, 2);
    assert.equal(overview.kpis.paying, 0);
    const channels = Object.fromEntries(overview.channels.map((row) => [row.key, row.registrations]));
    assert.deepEqual(channels, { whatsapp: 1, manual: 1 });
    const referrals = await marketer.get('/api/v1/partner/referrals');
    assert.deepEqual(referrals.data.map((row) => row.status), ['trial', 'trial']);
    assert.equal((await marketer.get('/api/v1/partner/notifications')).data.some((notice) => /New registration/.test(notice.title)), true);
  });

  it('pays 10% on the first payment only, on hold for 14 days', async () => {
    state.payment = await pay(state.shifa, 'SHIFA-1');
    await pay(state.shifa, 'SHIFA-2');
    const commissions = await marketer.get('/api/v1/partner/commissions');
    assert.equal(commissions.data.length, 1);
    const [first] = commissions.data;
    assert.equal(first.amount, 39_000);
    assert.equal(first.rate, 10);
    assert.equal(first.tier, 'Bronze');
    assert.equal(first.status, 'pending');
    const days = (Date.parse(first.releaseAt) - Date.parse(first.verifiedAt)) / 86_400_000;
    assert.equal(Math.round(days), 14);

    const wallet = await marketer.get('/api/v1/partner/wallet');
    assert.equal(wallet.money.pending, 39_000);
    assert.equal(wallet.money.available, 0);
    assert.equal(wallet.canRequest, false);
    await marketer.post('/api/v1/partner/withdrawals', {}, 400);

    const overview = await marketer.get('/api/v1/partner/overview');
    assert.equal(overview.kpis.paying, 1);
    assert.equal(overview.kpis.conversion, 50);
    assert.equal(overview.monthly.at(-1).amount, 39_000);
    const targets = await marketer.get('/api/v1/partner/targets');
    assert.equal(targets.conversions, 1);
    assert.equal(targets.remaining, 9);
    assert.equal(targets.nextRate, 10);
  });

  it('pays out the whole available balance once, after approval and a transfer reference', async () => {
    await releaseAll();
    const wallet = await marketer.get('/api/v1/partner/wallet');
    assert.equal(wallet.money.available, 39_000);
    assert.equal(wallet.canRequest, true);
    const requested = await marketer.post('/api/v1/partner/withdrawals', { methodId: wallet.methods[0].id }, 201);
    assert.match(requested.data.reference, /^WD-1\d{3}$/);
    assert.equal(requested.data.amount_paisa, 39_000);
    state.withdrawal = requested.data.id;
    const again = await marketer.call('POST', '/api/v1/partner/withdrawals', { methodId: wallet.methods[0].id });
    assert.equal(again.status, 409);
    assert.match(again.body.message, /One full-balance request at a time/);
    assert.equal((await marketer.get('/api/v1/partner/wallet')).money.reserved, 39_000);

    await admin.post(`/api/v1/platform/marketing/withdrawals/${state.withdrawal}/pay`, { transferReference: 'IBFT-1' }, 409);
    await admin.post(`/api/v1/platform/marketing/withdrawals/${state.withdrawal}/approve`);
    await admin.post(`/api/v1/platform/marketing/withdrawals/${state.withdrawal}/pay`, { transferReference: '' }, 400);
    const paid = await admin.post(`/api/v1/platform/marketing/withdrawals/${state.withdrawal}/pay`, { transferReference: 'ibft-20261229-01' });
    assert.equal(paid.data.status, 'paid');
    assert.equal(paid.data.transfer_reference, 'IBFT-20261229-01');

    const after = await marketer.get('/api/v1/partner/wallet');
    assert.equal(after.money.paid, 39_000);
    assert.equal(after.money.available, 0);
    assert.equal((await marketer.get('/api/v1/partner/commissions')).data[0].status, 'paid');
    const statement = await marketer.get(`/api/v1/partner/withdrawals/${state.withdrawal}`);
    assert.equal(statement.lines.length, 1);
    assert.equal(statement.lines[0].amount, 39_000);
    const payouts = await marketer.get('/api/v1/partner/payouts');
    assert.equal(payouts.transfers.length, 1);
    /* Nobody else's withdrawal. */
    await state.hira.get(`/api/v1/partner/withdrawals/${state.withdrawal}`, [403, 404]);
  });

  it('owes back a refund after payout, and cancels a commission refunded before it', async () => {
    await admin.post('/api/v1/auth/verify-identity', { password: SUPER_ADMIN.password });
    const refund = await admin.post(`/api/v1/platform/payments/${state.payment.id}/refund`, { amountPaisa: 390_000, reason: 'Changed their mind' });
    if (refund.status === 'pending') await admin.post(`/api/v1/platform/refunds/${refund.refundId}/complete`, { reference: 'RF-1' });
    const owed = await marketer.get('/api/v1/partner/wallet');
    assert.equal(owed.money.owed, 39_000);
    assert.equal(owed.money.available, 0);

    /* Noor pays, is refunded within the hold: the commission is gone and Noor counts as refunded. */
    const noorPayment = await pay(state.noor, 'NOOR-1', 130_000);
    const before = (await marketer.get('/api/v1/partner/commissions')).data.find((row) => row.pharmacyId === state.noor);
    assert.equal(before.status, 'pending');
    const second = await admin.post(`/api/v1/platform/payments/${noorPayment.id}/refund`, { amountPaisa: 130_000, reason: 'Duplicate' });
    if (second.status === 'pending') await admin.post(`/api/v1/platform/refunds/${second.refundId}/complete`, { reference: 'RF-2' });
    const noor = (await marketer.get('/api/v1/partner/commissions')).data.find((row) => row.pharmacyId === state.noor);
    assert.equal(noor.status, 'reversed');
    const referrals = await marketer.get('/api/v1/partner/referrals');
    assert.equal(referrals.data.find((row) => row.id === state.noor).status, 'refunded');
    const ledger = await admin.get('/api/v1/platform/marketing/ledger');
    assert.equal(ledger.data.find((row) => row.id === state.noor).ledgerStatus, 'reversed');
  });

  it('holds every payout while a risk review is open', async () => {
    const zam = await registerPharmacyWith('Zam', 'zam@partners.test', { mobile: '0333 1110000', ref: 'KSF-HIRA12' });
    await pay(zam.pharmacyId, 'ZAM-1');
    await releaseAll();
    const wallet = await state.hira.get('/api/v1/partner/wallet');
    assert.equal(wallet.canRequest, false);
    assert.match(wallet.blocked, /destination/, 'no payout destination yet');
    await admin.expect(200, 'PUT', `/api/v1/platform/marketing/partners/${state.hiraId}/payout-method`, { kind: 'jazzcash', title: 'Hira Malik', account: '0300 4441234' });
    const ready = await state.hira.get('/api/v1/partner/wallet');
    assert.equal(ready.money.available, 39_000);
    assert.equal(ready.methods[0].destination, 'JazzCash •••• 1234');

    await admin.post('/api/v1/platform/marketing/reviews', { partnerId: state.hiraId, reason: '' }, 400);
    const review = await admin.post('/api/v1/platform/marketing/reviews', { partnerId: state.hiraId, reason: 'Three sign-ups from one device' }, 201);
    assert.match(review.data.reference, /^RV-\d{3}$/);
    const held = await state.hira.get('/api/v1/partner/wallet');
    assert.equal(held.canRequest, false);
    assert.match(held.blocked, /on hold/);
    assert.equal((await state.hira.call('POST', '/api/v1/partner/withdrawals', { methodId: ready.methods[0].id })).status, 409);

    await admin.post(`/api/v1/platform/marketing/reviews/${review.data.id}/clear`, { note: 'Checked with the pharmacies' });
    const request = await state.hira.post('/api/v1/partner/withdrawals', { methodId: ready.methods[0].id }, 201);
    await admin.post(`/api/v1/platform/marketing/partners/${state.hiraId}/suspend`, { reason: 'Paused for a check' });
    await admin.post(`/api/v1/platform/marketing/partners/${state.hiraId}/reactivate`, {}, 409);
    await admin.post(`/api/v1/platform/marketing/withdrawals/${request.data.id}/reject`, { reason: 'Account under check' });
    assert.equal((await state.hira.get('/api/v1/partner/wallet')).money.available, 39_000, 'a rejected request gives the money back');
    await admin.post(`/api/v1/platform/marketing/partners/${state.hiraId}/reactivate`);
    /* A suspended partner's code brings nobody in; an active one's does again. */
    assert.equal((await new Client(server.base).get('/api/v1/public/referral/KSF-HIRA12')).kind, 'partner');
  });

  it('flags a pharmacy that has the same phone as one already on KSF', async () => {
    await registerPharmacyWith('Twin', 'twin@partners.test', { mobile: '+92 333 7771234', ref: state.code });
    const reviews = await admin.get('/api/v1/platform/marketing/reviews');
    const flagged = reviews.data.find((row) => row.kind === 'duplicate' && row.partner_id === state.partnerId);
    assert.ok(flagged, 'a duplicate review is opened');
    assert.equal(flagged.status, 'open');
    await admin.post(`/api/v1/platform/marketing/reviews/${flagged.id}/clear`, { note: 'Two branches of one owner' });
  });

  it('keeps leads private to the partner, refuses a duplicate, and tracks follow-ups', async () => {
    const lead = { pharmacyName: 'City Care Pharmacy', area: 'Gulberg', phone: '0300 9998887', source: 'visit', stage: 'contacted', nextFollowUp: '2020-01-01' };
    const noConsent = await marketer.call('POST', '/api/v1/partner/leads', lead);
    assert.equal(noConsent.status, 400);
    assert.equal(noConsent.body.message, 'Confirm permission to store contact information.');
    const saved = await marketer.post('/api/v1/partner/leads', { ...lead, consent: true }, 201);
    const duplicate = await marketer.call('POST', '/api/v1/partner/leads', { ...lead, pharmacyName: 'city care  pharmacy', consent: true });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.message, 'This lead already exists.');

    const due = await marketer.get('/api/v1/partner/follow-ups');
    assert.equal(due.due.length, 1);
    assert.equal((await marketer.get('/api/v1/partner/me')).stats.followUpsDue, 1);
    await marketer.post(`/api/v1/partner/leads/${saved.data.id}/contact`, { note: 'Demo booked', stage: 'demo', nextFollowUp: '2020-01-02' }, 400);
    const done = await marketer.post(`/api/v1/partner/leads/${saved.data.id}/contact`, { note: 'Demo booked', stage: 'demo' });
    assert.equal(done.data.stage, 'demo');
    assert.equal(done.data.next_follow_up, null);
    assert.equal(done.data.history.length, 2);
    assert.equal((await marketer.get('/api/v1/partner/follow-ups')).due.length, 0);
    const analytics = await marketer.get('/api/v1/partner/analytics');
    assert.equal(analytics.funnel.find((row) => row.stage === 'demo').count, 1);

    await state.hira.expect(404, 'PATCH', `/api/v1/partner/leads/${saved.data.id}`, { stage: 'new' });
    assert.equal((await state.hira.get('/api/v1/partner/leads')).data.length, 0);
  });

  it('saves a policy with rates that never fall, and shows partners resources and the leaderboard', async () => {
    const falling = await admin.expect(400, 'PUT', '/api/v1/platform/marketing/policy', { rates: [10, 12, 11, 18] });
    assert.match(falling.message, /non-decreasing/);
    const saved = await admin.expect(200, 'PUT', '/api/v1/platform/marketing/policy', { rates: [10, 13, 15, 18], rewards: [100_000, 300_000, 750_000, 1_500_000], holdDays: 7 });
    assert.equal(saved.data.tiers[1].rate, 13);
    assert.equal(saved.data.holdDays, 7);
    assert.equal((await marketer.get('/api/v1/partner/targets')).policy.tiers[1].rate, 13);

    /* The website's page for marketers shows the same rules to anyone, and nothing else. */
    const programme = await new Client(server.base).get('/api/v1/public/partner-programme');
    assert.deepEqual(Object.keys(programme.data).sort(), ['bonuses', 'holdDays', 'tiers', 'trialDays']);
    assert.deepEqual(programme.data.tiers.map((tier) => [tier.name, tier.from, tier.to, tier.rate]),
      [['Bronze', 1, 5, 10], ['Silver', 6, 15, 13], ['Gold', 16, 30, 15], ['Platinum', 31, null, 18]]);
    assert.deepEqual(programme.data.bonuses.map((bonus) => bonus.amount_paisa), [100_000, 300_000, 750_000, 1_500_000]);
    assert.equal(programme.data.holdDays, 7);
    assert.ok(programme.data.trialDays > 0);

    await admin.post('/api/v1/platform/marketing/resources', { title: 'KSF walkthrough', url: 'http://example.com/video' }, 400);
    await admin.post('/api/v1/platform/marketing/resources', { title: 'KSF walkthrough', url: 'https://example.com/video', kind: 'video' }, 201);
    const resources = await marketer.get('/api/v1/partner/resources');
    assert.equal(resources.data[0].title, 'KSF walkthrough');
    assert.equal(resources.code, state.code);

    const board = await marketer.get('/api/v1/partner/leaderboard');
    assert.ok(board.data.some((row) => row.you && row.name === 'You'));
    assert.ok(board.data.some((row) => row.name === 'Hira M.'));

    const training = await marketer.get('/api/v1/partner/me');
    for (const question of training.training) {
      const wrong = await marketer.post('/api/v1/partner/training', { key: question.key, answer: 'a' });
      if (!wrong.correct) await marketer.post('/api/v1/partner/training', { key: question.key, answer: 'b' });
    }
    assert.equal((await marketer.get('/api/v1/partner/me')).data.training.done, 3);
  });

  it('gives the Super Admin the whole picture: KPIs, targets, activity and contribution', async () => {
    const overview = await admin.get('/api/v1/platform/marketing/overview');
    assert.equal(overview.kpis.activePartners, 2);
    assert.ok(overview.activity.length > 0);
    const ali = overview.performance.find((row) => row.id === state.partnerId);
    assert.equal(ali.signups, 3);
    assert.equal(ali.payers, 1);
    assert.equal(ali.contribution, ali.firstPayments - ali.acquisitionCost);
    const detail = await admin.get(`/api/v1/platform/marketing/partners/${state.partnerId}`);
    assert.equal(detail.data.payoutMethods[0].account, 'PK36UNIL0109000212345678', 'the Super Admin sees the whole account to pay it');
    const withdrawals = await admin.get('/api/v1/platform/marketing/withdrawals');
    assert.ok(withdrawals.data.some((row) => row.status === 'paid'));
  });
});
