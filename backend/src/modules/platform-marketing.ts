/* ==========================================================================
   Super Admin: the marketing partner programme (2.12.0)
   --------------------------------------------------------------------------
     Marketing overview   active partners, first payments, withdrawals and
                          reviews waiting, monthly targets, recent activity,
                          and each partner's cost and contribution
     Partners             approve, add, edit, suspend and reactivate
     Commission policy    tier rates, monthly bonuses, the hold period
     Payment ledger       every referred pharmacy, its first payment and the
                          commission on it
     Withdrawals          approve, reject, record the transfer
     Risk reviews         hold a partner's payouts, then clear or suspend
     Resources            links partners see under Marketing materials

   Seeing it: platform.marketing.view. Changing partners, the policy,
   reviews and resources: platform.marketing.manage. Money leaving KSF
   (approving and paying withdrawals, payout details) is the finance desk's:
   platform.finance.manage.
   ========================================================================== */

import { env } from '../config/env.js';
import { col, tx, s } from '../db/mongo.js';
import type { Partner, PayoutMethod, User } from '../db/types.js';
import { HttpError, bad, conflict, missing } from '../core/errors.js';
import { logActivity } from '../core/trails.js';
import { isEmail, isPkPhone, nowIso, randomUUID, sanitiseText, toInt, toStr, uid } from '../core/util.js';
import { platformRoute, type SignedInCtx } from '../http/router.js';
import { hashPassword, passwordProblem } from '../security/password.js';
import { sendMail } from '../services/mailer.js';
import { RESOURCE_KINDS, PAYOUT_KINDS, maskAccount, monthOf, rateFor } from '../domain/partners.js';
import {
  balances, checkPartnerCode, closeReview, decideWithdrawal, getPolicy, newPartnerCode, notifyPartner, openReview, partnerEvent,
  partnerLink, reverseCommission, savePolicy, settle
} from '../services/partners.js';
import { conversionsByPartner, maskedMethod, partnerView, policyView, referralRows } from './partners.js';
import { platformAllows } from '../domain/platform.js';

const VIEW = 'platform.marketing.view';
const MANAGE = 'platform.marketing.manage';
const MONEY_VIEW = ['platform.marketing.view', 'platform.finance.view'] as const;
const MONEY = 'platform.finance.manage';

const trail = (ctx: SignedInCtx) => ({ pharmacyId: null, user: ctx.user, ip: ctx.ip, userAgent: ctx.userAgent });
const actor = (ctx: SignedInCtx) => ({ id: ctx.user.id, name: ctx.user.full_name });
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const rupees = (paisa: number) => `Rs ${(paisa / 100).toLocaleString('en-PK')}`;

async function partnerOr404(id: string): Promise<Partner> {
  const partner = await col.partners().findOne({ _id: toStr(id, 60) });
  if (!partner) return missing('That partner could not be found.');
  return partner;
}

/** Who may see a payout account number in full: the finance desk and the Super Admin. */
const seesAccounts = (ctx: SignedInCtx) => platformAllows(ctx, ['platform.finance.view', MONEY]);

/* ============================== OVERVIEW =============================== */
/** Per partner: signups, paid this month, first payments, what they cost and what they brought in. */
async function performance() {
  await settle();
  const month = monthOf(nowIso());
  const [partners, rows, thisMonth, bonuses] = await Promise.all([
    col.partners().find({ status: { $in: ['active', 'suspended'] } }).sort({ name: 1 }).toArray(),
    referralRows(),
    conversionsByPartner(month),
    col.partnerBonuses().aggregate<{ _id: string; total: number }>([{ $group: { _id: '$partner_id', total: { $sum: '$amount_paisa' } } }]).toArray()
  ]);
  const bonusOf = new Map(bonuses.map((row) => [row._id, row.total]));
  return partners.map((partner) => {
    const mine = rows.filter((row) => row.partnerId === partner.id);
    const paying = mine.filter((row) => row.status === 'subscribed');
    const firstPayments = sum(paying.map((row) => (row.commission?.net ?? 0) - (row.commission?.refunded ?? 0)));
    const commission = sum(paying.map((row) => (row.commission?.amount ?? 0) - (row.commission?.clawback ?? 0)));
    const bonus = bonusOf.get(partner.id) ?? 0;
    const cost = partner.marketing_spend_paisa + commission + bonus;
    return {
      id: partner.id, name: partner.name, territory: partner.territory, code: partner.code, status: partner.status,
      target: partner.monthly_target, signups: mine.length, paidThisMonth: thisMonth.get(partner.id) ?? 0, payers: paying.length,
      firstPayments, spend: partner.marketing_spend_paisa, commission, bonus, acquisitionCost: cost,
      costPerPayer: paying.length ? Math.round(cost / paying.length) : null, contribution: firstPayments - cost
    };
  });
}

platformRoute('GET', '/api/v1/platform/marketing/overview', VIEW, async () => {
  const [table, counts, withdrawals, reviews, events, rows] = await Promise.all([
    performance(),
    col.partners().aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]).toArray(),
    col.partnerWithdrawals().find({ status: { $in: ['requested', 'approved'] } }, { projection: { amount_paisa: 1 } }).toArray(),
    col.partnerReviews().countDocuments({ status: 'open' }),
    col.partnerEvents().find({}).sort({ created_at: -1 }).limit(10).toArray(),
    referralRows()
  ]);
  const count = (status: string) => counts.find((row) => row._id === status)?.n ?? 0;
  const names = new Map((await col.partners().find({}, { projection: { name: 1 } }).toArray()).map((row) => [row._id, row.name]));
  return {
    kpis: {
      activePartners: count('active'), pending: count('pending'), suspended: count('suspended'),
      firstPayments: sum(table.map((row) => row.firstPayments)), payers: sum(table.map((row) => row.payers)),
      withdrawalsAmount: sum(withdrawals.map((row) => row.amount_paisa)), withdrawalsOpen: withdrawals.length, openReviews: reviews,
      registrations: rows.length, trials: rows.filter((row) => row.status === 'trial').length
    },
    targets: table.filter((row) => row.status === 'active').map((row) => ({ id: row.id, name: row.name, code: row.code, conversions: row.paidThisMonth, target: row.target })),
    activity: events.map(({ _id, ...event }) => ({ ...event, partner_name: event.partner_id ? names.get(event.partner_id) ?? null : null })),
    performance: table
  };
});

platformRoute('GET', '/api/v1/platform/marketing/activity', VIEW, async (ctx) => {
  const partnerId = toStr(ctx.query.get('partner'), 60);
  const rows = await col.partnerEvents().find(partnerId ? { partner_id: partnerId } : {}).sort({ created_at: -1 }).limit(300).toArray();
  const names = new Map((await col.partners().find({}, { projection: { name: 1 } }).toArray()).map((row) => [row._id, row.name]));
  return { data: rows.map(({ _id, ...event }) => ({ ...event, partner_name: event.partner_id ? names.get(event.partner_id) ?? null : null })) };
});

/* =============================== PARTNERS ============================== */
platformRoute('GET', '/api/v1/platform/marketing/partners', VIEW, async () => {
  const policy = await getPolicy();
  const month = monthOf(nowIso());
  const [partners, users, counts, signups, openWithdrawals, openReviews] = await Promise.all([
    col.partners().find({}).sort({ status: 1, created_at: -1 }).limit(2000).toArray(),
    col.users().find({ is_marketer: 1 }, { projection: { last_login_at: 1, status: 1 } }).toArray(),
    conversionsByPartner(month),
    col.pharmacies().aggregate<{ _id: string; n: number }>([{ $match: { partner_id: { $type: 'string' } } }, { $group: { _id: '$partner_id', n: { $sum: 1 } } }]).toArray(),
    col.partnerWithdrawals().aggregate<{ _id: string; n: number }>([{ $match: { status: { $in: ['requested', 'approved'] } } }, { $group: { _id: '$partner_id', n: { $sum: 1 } } }]).toArray(),
    col.partnerReviews().aggregate<{ _id: string; n: number }>([{ $match: { status: 'open' } }, { $group: { _id: '$partner_id', n: { $sum: 1 } } }]).toArray()
  ]);
  const userOf = new Map(users.map((row) => [row._id, row]));
  const by = (rows: { _id: string; n: number }[]) => new Map(rows.map((row) => [row._id, row.n]));
  const signupOf = by(signups);
  const withdrawalOf = by(openWithdrawals);
  const reviewOf = by(openReviews);
  return {
    data: partners.map((partner) => {
      const conversions = counts.get(partner.id) ?? 0;
      return {
        ...partnerView(partner), conversions, nextRate: rateFor(policy, conversions + 1, partner.rate_override).rate,
        marketingSpend: partner.marketing_spend_paisa, signups: signupOf.get(partner.id) ?? 0,
        openWithdrawals: withdrawalOf.get(partner.id) ?? 0, openReviews: reviewOf.get(partner.id) ?? 0,
        lastLoginAt: userOf.get(partner.user_id)?.last_login_at ?? null
      };
    }),
    policy: policyView(policy)
  };
});

platformRoute('GET', '/api/v1/platform/marketing/partners/:id', VIEW, async (ctx) => {
  const partner = await partnerOr404(ctx.params.id);
  const full = seesAccounts(ctx);
  const [money, referrals, withdrawals, reviews, events] = await Promise.all([
    balances(partner.id),
    referralRows({ partner_id: partner.id }),
    col.partnerWithdrawals().find({ partner_id: partner.id }).sort({ requested_at: -1 }).limit(100).toArray(),
    col.partnerReviews().find({ partner_id: partner.id }).sort({ opened_at: -1 }).limit(50).toArray(),
    col.partnerEvents().find({ partner_id: partner.id }).sort({ created_at: -1 }).limit(50).toArray()
  ]);
  return {
    data: {
      ...partnerView(partner), cnic: full ? partner.cnic : partnerView(partner).cnic, marketingSpend: partner.marketing_spend_paisa,
      payoutMethods: partner.payout_methods.map((method) => ({ ...maskedMethod(method), account: full ? method.account : null }))
    },
    money, referrals, withdrawals: withdrawals.map(({ _id, ...row }) => row), reviews: reviews.map(({ _id, ...row }) => row),
    activity: events.map(({ _id, ...row }) => row), seesAccounts: full
  };
});

function readNumbers(body: Record<string, unknown>, current?: Partner) {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const target = has('monthlyTarget') ? toInt(body.monthlyTarget, -1) : current?.monthly_target ?? 10;
  const rate = has('rateOverride') ? Number(body.rateOverride) : current?.rate_override ?? 0;
  const spend = has('marketingSpendPaisa') ? toInt(body.marketingSpendPaisa, -1) : current?.marketing_spend_paisa ?? 0;
  if (!Number.isInteger(target) || target < 0 || target > 10_000) throw new HttpError(400, 'The monthly target is a whole number of paid conversions, 0 or more.', 'monthlyTarget');
  if (!Number.isFinite(rate) || rate < 0 || rate > 50) throw new HttpError(400, 'The rate is between 0% and 50%. 0 uses the tiers.', 'rateOverride');
  if (!Number.isInteger(spend) || spend < 0 || spend > 10_000_000_000) throw new HttpError(400, 'Marketing spend is an amount in rupees, 0 or more.', 'marketingSpendPaisa');
  return { target, rate: Math.round(rate * 100) / 100, spend };
}

/** The Super Admin adds a partner directly: an account, approved, with a temporary password handed over in person. */
platformRoute('POST', '/api/v1/platform/marketing/partners', MANAGE, async (ctx) => {
  const name = sanitiseText(ctx.body.name, 120);
  const territory = sanitiseText(ctx.body.territory, 80);
  const email = toStr(ctx.body.email, 160).toLowerCase();
  const phone = toStr(ctx.body.phone, 40);
  const city = sanitiseText(ctx.body.city, 60);
  const password = String(ctx.body.password || '');
  if (!name || !territory) throw new HttpError(400, 'Name and territory are required.', name ? 'territory' : 'name');
  if (!isEmail(email)) throw new HttpError(400, 'Enter the partner’s e-mail address: it is how they sign in.', 'email');
  if (phone && !isPkPhone(phone)) throw new HttpError(400, 'Enter a valid Pakistani mobile number, for example 0300 1234567.', 'phone');
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem, 'password');
  const numbers = readNumbers(ctx.body);
  const code = ctx.body.code ? await checkPartnerCode(ctx.body.code) : await newPartnerCode(name);
  if (await col.users().findOne({ email }, { projection: { _id: 1 } })) throw new HttpError(409, 'Somebody already signs in with that e-mail address.', 'email');

  const at = nowIso();
  const userId = uid('USR');
  const partnerId = `PT-${randomUUID().slice(0, 8).toUpperCase()}`;
  const user: User = {
    _id: userId, id: userId, pharmacy_id: null, branch_id: null, role_id: null, is_marketer: 1, job_title: 'Marketing partner',
    full_name: name, email, phone: phone || null, cnic: null, pharmacist_reg_no: null,
    password_hash: await hashPassword(password), password_changed_at: at, must_change_password: 1, status: 'active',
    failed_attempts: 0, locked_until: null, last_login_at: null, email_verified_at: null, totp_secret: null, totp_enabled: 0,
    totp_confirmed_at: null, recovery_generated_at: null, is_owner: 0, theme: null, created_at: at, updated_at: at
  };
  const partner: Partner = {
    _id: partnerId, id: partnerId, user_id: userId, name, email, phone: phone || null, city: city || null, territory, cnic: null, experience: null,
    status: 'active', code, monthly_target: numbers.target, rate_override: numbers.rate, marketing_spend_paisa: numbers.spend,
    payout_methods: [], agreed_at: null, training: {}, training_completed_at: null, submitted_at: at, approved_at: at, approved_by: ctx.user.id,
    status_reason: null, created_by: ctx.user.id, created_at: at, updated_at: at
  };
  try {
    await tx(async () => {
      await col.users().insertOne(user, s());
      await col.partners().insertOne(partner, s());
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'That e-mail address or referral code is already in use.', 'email');
    throw error;
  }
  await partnerEvent({ partnerId, kind: 'partner-added', summary: `${name} added as a partner · ${territory} · ${code}`, actorName: ctx.user.full_name });
  await logActivity(trail(ctx), { action: 'platform.partner-added', entity: 'partner', entityId: partnerId, summary: `${name} added as a marketing partner (${code})`, meta: { email, territory } });
  sendMail({
    to: email, subject: 'Your KSF marketing partner account',
    text: `Assalam-o-alaikum ${name},\n\nKSF has opened a marketing partner account for you, covering ${territory}. Your referral code is ${code}.\n\nSign in at ${env.PUBLIC_APP_URL}/login with this e-mail address and the temporary password KSF gives you. You will be asked to choose your own password straight away, then to add where your commission is paid.\n\nKSF`
  }).catch((error) => console.warn('[KSF] partner welcome e-mail failed:', (error as Error).message));
  return { data: partnerView(partner), message: `${name} can now sign in. Their code is ${code}.`, __status: 201 };
});

platformRoute('PATCH', '/api/v1/platform/marketing/partners/:id', MANAGE, async (ctx) => {
  const partner = await partnerOr404(ctx.params.id);
  const has = (key: string) => Object.prototype.hasOwnProperty.call(ctx.body, key);
  const name = has('name') ? sanitiseText(ctx.body.name, 120) : partner.name;
  const territory = has('territory') ? sanitiseText(ctx.body.territory, 80) : partner.territory ?? '';
  if (!name || !territory) throw new HttpError(400, 'Name and territory are required.', name ? 'territory' : 'name');
  const phone = has('phone') ? toStr(ctx.body.phone, 40) : partner.phone ?? '';
  if (phone && !isPkPhone(phone)) throw new HttpError(400, 'Enter a valid Pakistani mobile number, for example 0300 1234567.', 'phone');
  const city = has('city') ? sanitiseText(ctx.body.city, 60) : partner.city ?? '';
  const numbers = readNumbers(ctx.body, partner);
  const code = has('code') && ctx.body.code ? await checkPartnerCode(ctx.body.code, partner.id) : partner.code;
  const at = nowIso();
  await col.partners().updateOne({ _id: partner.id }, {
    $set: {
      name, territory, phone: phone || null, city: city || null, code, monthly_target: numbers.target, rate_override: numbers.rate,
      marketing_spend_paisa: numbers.spend, updated_at: at
    }
  });
  await col.users().updateOne({ _id: partner.user_id }, { $set: { full_name: name, phone: phone || null, updated_at: at } });
  const changes = [
    code !== partner.code ? `code ${partner.code ?? '—'} → ${code}` : '', numbers.target !== partner.monthly_target ? `target ${numbers.target}` : '',
    numbers.rate !== partner.rate_override ? `rate ${numbers.rate ? `${numbers.rate}%` : 'tiers'}` : '', territory !== partner.territory ? `territory ${territory}` : ''
  ].filter(Boolean).join(', ');
  await partnerEvent({ partnerId: partner.id, kind: 'partner-edited', summary: `${name} updated${changes ? `: ${changes}` : ''}`, actorName: ctx.user.full_name });
  await logActivity(trail(ctx), { action: 'platform.partner-edited', entity: 'partner', entityId: partner.id, summary: `${name} updated${changes ? `: ${changes}` : ''}` });
  if (code !== partner.code && partner.status === 'active') {
    await notifyPartner(partner, { title: `Your referral code is now ${code}`, body: 'Share the new code or link from now on. Pharmacies that registered with the old one stay yours.', link: '/partner/materials' });
  }
  return { data: partnerView((await col.partners().findOne({ _id: partner.id }))!), message: 'Partner saved.' };
});

platformRoute('POST', '/api/v1/platform/marketing/partners/:id/approve', MANAGE, async (ctx) => {
  const partner = await partnerOr404(ctx.params.id);
  if (partner.status !== 'pending') conflict(partner.status === 'profile' ? 'This partner has not sent their profile yet.' : `This partner is ${partner.status}, not waiting for approval.`);
  const numbers = readNumbers(ctx.body, partner);
  const code = ctx.body.code ? await checkPartnerCode(ctx.body.code, partner.id) : partner.code ?? await newPartnerCode(partner.name);
  const at = nowIso();
  await col.partners().updateOne({ _id: partner.id, status: 'pending' }, {
    $set: {
      status: 'active', code, monthly_target: numbers.target, rate_override: numbers.rate, marketing_spend_paisa: numbers.spend,
      approved_at: at, approved_by: ctx.user.id, status_reason: null, updated_at: at,
      payout_methods: partner.payout_methods.map((method) => ({ ...method, approved: 1 as const }))
    }
  });
  await partnerEvent({ partnerId: partner.id, kind: 'approved', summary: `${partner.name} approved · ${code}`, actorName: ctx.user.full_name });
  await logActivity(trail(ctx), { action: 'platform.partner-approved', entity: 'partner', entityId: partner.id, summary: `${partner.name} approved as a marketing partner (${code})` });
  await notifyPartner(partner, { title: 'Welcome to the KSF partner programme', body: `You are approved. Your referral code is ${code}. Share your link to start earning.`, link: '/partner' });
  sendMail({
    to: partner.email, subject: 'You are approved as a KSF marketing partner',
    text: `Assalam-o-alaikum ${partner.name},\n\nYour KSF marketing partner account is approved.\n\nYour referral code: ${code}\nYour link: ${partnerLink(code)}\n\nSign in at ${env.PUBLIC_APP_URL}/login to see your dashboard, materials and commission.\n\nKSF`
  }).catch((error) => console.warn('[KSF] partner approval e-mail failed:', (error as Error).message));
  return { data: partnerView((await col.partners().findOne({ _id: partner.id }))!), message: `${partner.name} is approved. Code ${code}.` };
});

async function setStatus(ctx: SignedInCtx, status: 'rejected' | 'suspended' | 'active') {
  const partner = await partnerOr404(ctx.params.id);
  const reason = toStr(ctx.body.reason, 300).trim();
  const at = nowIso();
  if (status === 'rejected') {
    if (partner.status !== 'pending' && partner.status !== 'profile') conflict(`This partner is ${partner.status}; suspend them instead.`);
    if (reason.length < 4) throw new HttpError(400, 'Give a reason: the applicant reads it.', 'reason');
  } else if (status === 'suspended') {
    if (partner.status !== 'active') conflict(`This partner is ${partner.status}, not active.`);
    if (reason.length < 4) throw new HttpError(400, 'Give a reason for the suspension.', 'reason');
  } else {
    if (partner.status !== 'suspended') conflict(`This partner is ${partner.status}, not suspended.`);
    const [withdrawals, reviews] = await Promise.all([
      col.partnerWithdrawals().countDocuments({ partner_id: partner.id, status: { $in: ['requested', 'approved'] } }),
      col.partnerReviews().countDocuments({ partner_id: partner.id, status: 'open' })
    ]);
    if (withdrawals || reviews) conflict('Resolve the partner’s open withdrawals and risk reviews before reactivating them.');
  }
  await col.partners().updateOne({ _id: partner.id }, { $set: { status, status_reason: status === 'active' ? null : reason, updated_at: at } });
  const word = status === 'active' ? 'reactivated' : status;
  await partnerEvent({ partnerId: partner.id, kind: word, summary: `${partner.name} ${word}${reason ? `: ${reason}` : ''}`, actorName: ctx.user.full_name });
  await logActivity(trail(ctx), { action: `platform.partner-${word}`, entity: 'partner', entityId: partner.id, severity: status === 'active' ? 'info' : 'warn', summary: `${partner.name} ${word}${reason ? `: ${reason}` : ''}` });
  await notifyPartner(partner, status === 'active'
    ? { title: 'Your partner account is active again', body: 'Your code works again and you can request withdrawals.', link: '/partner' }
    : { title: status === 'rejected' ? 'Your partner application was not approved' : 'Your partner account is suspended', body: reason, severity: 'warn', link: '/partner' });
  if (status === 'rejected') {
    sendMail({
      to: partner.email, subject: 'Your KSF partner application',
      text: `Assalam-o-alaikum ${partner.name},\n\nThank you for applying to the KSF marketing partner programme. We could not approve it this time:\n\n${reason}\n\nYou can sign in, correct your profile and send it again.\n\nKSF`
    }).catch(() => { /* never block on the mail server */ });
  }
  return { data: partnerView((await col.partners().findOne({ _id: partner.id }))!), message: `${partner.name} ${word}.` };
}

platformRoute('POST', '/api/v1/platform/marketing/partners/:id/reject', MANAGE, (ctx) => setStatus(ctx, 'rejected'));
platformRoute('POST', '/api/v1/platform/marketing/partners/:id/suspend', MANAGE, (ctx) => setStatus(ctx, 'suspended'));
platformRoute('POST', '/api/v1/platform/marketing/partners/:id/reactivate', MANAGE, (ctx) => setStatus(ctx, 'active'));

/** The finance desk sets where a partner is paid (the partner cannot change it themselves once approved). */
platformRoute('PUT', '/api/v1/platform/marketing/partners/:id/payout-method', MONEY, async (ctx) => {
  const partner = await partnerOr404(ctx.params.id);
  if (await col.partnerWithdrawals().findOne({ partner_id: partner.id, status: { $in: ['requested', 'approved'] } }, { projection: { _id: 1 } })) {
    conflict('A withdrawal is in progress. Pay or reject it before changing the payout details.');
  }
  const kind = toStr(ctx.body.kind, 20) as PayoutMethod['kind'];
  if (!PAYOUT_KINDS.includes(kind)) throw new HttpError(400, 'Choose a bank account, Easypaisa or JazzCash.', 'kind');
  const title = sanitiseText(ctx.body.title, 80);
  if (title.length < 3) throw new HttpError(400, 'Enter the account holder’s name.', 'title');
  const account = toStr(ctx.body.account, 40).replace(/\s+/g, '').toUpperCase();
  const bankName = kind === 'bank' ? sanitiseText(ctx.body.bankName, 60) : null;
  if (kind === 'bank' && (!bankName || !/^[A-Z0-9]{8,34}$/.test(account))) throw new HttpError(400, 'Enter the bank and the account number or IBAN.', 'account');
  if (kind !== 'bank' && !isPkPhone(account)) throw new HttpError(400, 'Enter the mobile wallet number, for example 0300 1234567.', 'account');
  const method: PayoutMethod = { id: randomUUID(), kind, title, bank_name: bankName, account, approved: 1 };
  await col.partners().updateOne({ _id: partner.id }, { $set: { payout_methods: [method], updated_at: nowIso() } });
  await partnerEvent({ partnerId: partner.id, kind: 'payout-method', summary: `Payout destination changed to ${maskAccount(method)}`, actorName: ctx.user.full_name });
  await logActivity(trail(ctx), { action: 'platform.partner-payout-changed', entity: 'partner', entityId: partner.id, severity: 'warn', summary: `${partner.name}: payout destination changed to ${maskAccount(method)}` });
  await notifyPartner(partner, { title: 'Your payout destination changed', body: `Withdrawals now go to ${maskAccount(method)}. If you did not ask for this, contact KSF at once.`, severity: 'warn', link: '/partner/account' });
  return { ok: true, message: `Payouts now go to ${maskAccount(method)}.` };
});

/* ============================ COMMISSION POLICY ========================= */
platformRoute('GET', '/api/v1/platform/marketing/policy', MONEY_VIEW, async () => ({ data: policyView(await getPolicy()) }));

platformRoute('PUT', '/api/v1/platform/marketing/policy', MANAGE, async (ctx) => {
  const before = await getPolicy();
  const saved = await savePolicy({ rates: ctx.body.rates, rewards: ctx.body.rewards, holdDays: ctx.body.holdDays }, ctx.user.id);
  const summary = `Commission policy saved: ${saved.tiers.map((tier) => `${tier.name} ${tier.rate}%`).join(', ')}; hold ${saved.hold_days} days`;
  await partnerEvent({ partnerId: null, kind: 'policy', summary, actorName: ctx.user.full_name });
  await logActivity(trail(ctx), { action: 'platform.partner-policy', entity: 'policy', entityId: 'policy', severity: 'warn', summary, meta: { before: { tiers: before.tiers, bonuses: before.bonuses, hold: before.hold_days } } });
  return { data: policyView({ ...saved, updated_at: nowIso() }), message: 'Policy saved. It applies to payments verified from now on.' };
});

/* ============================== PAYMENT LEDGER ========================== */
platformRoute('GET', '/api/v1/platform/marketing/ledger', MONEY_VIEW, async () => {
  await settle();
  const [rows, partners] = await Promise.all([referralRows(), col.partners().find({}, { projection: { name: 1, code: 1 } }).toArray()]);
  const partnerOf = new Map(partners.map((row) => [row._id, row]));
  return {
    data: rows.map((row) => ({
      ...row, partner: partnerOf.get(row.partnerId)?.name ?? '—', partnerCode: partnerOf.get(row.partnerId)?.code ?? null,
      ledgerStatus: row.commission ? (row.commission.reserved ? 'reserved' : row.commission.status) : row.status === 'trial' ? 'trial' : 'expired'
    })),
    totals: {
      net: sum(rows.map((row) => (row.commission?.net ?? 0) - (row.commission?.refunded ?? 0))),
      commission: sum(rows.filter((row) => row.commission && row.commission.status !== 'reversed').map((row) => row.commission!.amount))
    }
  };
});

platformRoute('POST', '/api/v1/platform/marketing/commissions/:id/reverse', MANAGE, async (ctx) => {
  await reverseCommission({ commissionId: toStr(ctx.params.id, 60), reason: ctx.body.reason, actorName: ctx.user.full_name });
  await logActivity(trail(ctx), { action: 'platform.commission-reversed', entity: 'commission', entityId: ctx.params.id, severity: 'warn', summary: `Commission ${ctx.params.id} reversed: ${toStr(ctx.body.reason, 200)}` });
  return { ok: true, message: 'Commission reversed.' };
});

/* =============================== WITHDRAWALS ============================ */
platformRoute('GET', '/api/v1/platform/marketing/withdrawals', MONEY_VIEW, async (ctx) => {
  const full = seesAccounts(ctx);
  const [rows, partners, reviews] = await Promise.all([
    col.partnerWithdrawals().find({}).sort({ requested_at: -1 }).limit(1000).toArray(),
    col.partners().find({}, { projection: { name: 1, code: 1, payout_methods: 1, territory: 1 } }).toArray(),
    col.partnerReviews().find({ status: 'open' }, { projection: { partner_id: 1, reference: 1 } }).toArray()
  ]);
  const partnerOf = new Map(partners.map((row) => [row._id, row]));
  const reviewOf = new Map(reviews.map((row) => [row.partner_id, row.reference]));
  return {
    data: rows.map(({ _id, commission_ids: commissions, bonus_ids: bonuses, clawbacks, ...row }) => {
      const partner = partnerOf.get(row.partner_id);
      const method = partner?.payout_methods.find((entry) => entry.id === row.method_id);
      return {
        ...row, partner: partner?.name ?? '—', partnerCode: partner?.code ?? null, territory: partner?.territory ?? null,
        items: commissions.length + bonuses.length, clawback_paisa: sum(clawbacks.map((entry) => entry.amount_paisa)),
        account: full && method ? { kind: method.kind, title: method.title, bankName: method.bank_name, account: method.account } : null,
        heldBy: reviewOf.get(row.partner_id) ?? null
      };
    }),
    seesAccounts: full
  };
});

for (const action of ['approve', 'reject', 'pay'] as const) {
  platformRoute('POST', `/api/v1/platform/marketing/withdrawals/:id/${action}`, MONEY, async (ctx) => {
    const withdrawal = await decideWithdrawal({ id: ctx.params.id, action, reason: ctx.body.reason, transferReference: ctx.body.transferReference, actor: actor(ctx) });
    const word = { approve: 'approved', reject: 'rejected', pay: 'paid' }[action];
    await logActivity(trail(ctx), {
      action: `platform.withdrawal-${word}`, entity: 'withdrawal', entityId: withdrawal.id, severity: 'warn',
      summary: `Withdrawal ${withdrawal.reference} (${rupees(withdrawal.amount_paisa)}) ${action === 'pay' ? `paid · ref ${withdrawal.transfer_reference}` : word}`
    });
    const { _id, ...out } = withdrawal;
    return { data: out, message: action === 'pay' ? `${withdrawal.reference} recorded as paid.` : action === 'approve' ? `${withdrawal.reference} approved. Record the transfer once it is sent.` : `${withdrawal.reference} rejected.` };
  });
}

/* =============================== RISK REVIEWS =========================== */
platformRoute('GET', '/api/v1/platform/marketing/reviews', VIEW, async () => {
  const [rows, partners] = await Promise.all([
    col.partnerReviews().find({}).sort({ status: 1, opened_at: -1 }).limit(1000).toArray(),
    col.partners().find({}, { projection: { name: 1, code: 1, status: 1 } }).toArray()
  ]);
  const partnerOf = new Map(partners.map((row) => [row._id, row]));
  const pharmacies = new Map((await col.pharmacies().find({ _id: { $in: rows.map((row) => row.pharmacy_id).filter((id): id is string => !!id) } }, { projection: { name: 1 } }).toArray()).map((row) => [row._id, row.name]));
  return {
    data: rows.map(({ _id, ...row }) => ({
      ...row, partner: partnerOf.get(row.partner_id)?.name ?? '—', partnerCode: partnerOf.get(row.partner_id)?.code ?? null,
      partnerStatus: partnerOf.get(row.partner_id)?.status ?? null, pharmacy: row.pharmacy_id ? pharmacies.get(row.pharmacy_id) ?? null : null
    }))
  };
});

platformRoute('POST', '/api/v1/platform/marketing/reviews', MANAGE, async (ctx) => {
  const partner = await partnerOr404(toStr(ctx.body.partnerId, 60));
  const review = await openReview({ partnerId: partner.id, reason: ctx.body.reason, actor: actor(ctx) });
  await logActivity(trail(ctx), { action: 'platform.partner-review-opened', entity: 'partner', entityId: partner.id, severity: 'warn', summary: `${review.reference}: payouts held for ${partner.name}: ${review.reason}` });
  const { _id, ...out } = review;
  return { data: out, message: `${review.reference} opened. ${partner.name}’s payouts are on hold.`, __status: 201 };
});

for (const outcome of ['clear', 'suspend'] as const) {
  platformRoute('POST', `/api/v1/platform/marketing/reviews/:id/${outcome}`, MANAGE, async (ctx) => {
    const review = await col.partnerReviews().findOne({ _id: toStr(ctx.params.id, 60) }, { projection: { reference: 1, partner_id: 1 } });
    await closeReview({ id: ctx.params.id, outcome: outcome === 'clear' ? 'cleared' : 'suspended', note: ctx.body.note, actor: actor(ctx) });
    await logActivity(trail(ctx), {
      action: `platform.partner-review-${outcome === 'clear' ? 'cleared' : 'suspended'}`, entity: 'partner', entityId: review?.partner_id ?? null, severity: 'warn',
      summary: `${review?.reference ?? 'Review'} ${outcome === 'clear' ? 'cleared' : 'closed and partner suspended'}`
    });
    return { ok: true, message: outcome === 'clear' ? 'Review cleared: payouts are open again.' : 'Review closed and the partner suspended.' };
  });
}

/* ================================ RESOURCES ============================= */
platformRoute('GET', '/api/v1/platform/marketing/resources', VIEW, async () => {
  const rows = await col.partnerResources().find({}).sort({ created_at: -1 }).limit(500).toArray();
  return { data: rows.map(({ _id, ...row }) => row), kinds: RESOURCE_KINDS };
});

platformRoute('POST', '/api/v1/platform/marketing/resources', MANAGE, async (ctx) => {
  const title = sanitiseText(ctx.body.title, 120);
  const url = toStr(ctx.body.url, 500).trim();
  const kind = (toStr(ctx.body.kind, 20) || 'other') as (typeof RESOURCE_KINDS)[number];
  const https = (() => { try { return new URL(url).protocol === 'https:'; } catch { return false; } })();
  if (title.length < 2 || !https) throw new HttpError(400, 'Use a name and an HTTPS URL.', title.length < 2 ? 'title' : 'url');
  if (!RESOURCE_KINDS.includes(kind)) bad('Choose what kind of resource it is.', 'kind');
  const id = `RS-${randomUUID().slice(0, 8).toUpperCase()}`;
  const doc = { _id: id, id, title, url, kind, created_by: ctx.user.id, created_by_name: ctx.user.full_name, created_at: nowIso() };
  await col.partnerResources().insertOne(doc);
  await partnerEvent({ partnerId: null, kind: 'resource', summary: `Resource published: ${title}`, actorName: ctx.user.full_name });
  const active = await col.partners().find({ status: 'active' }, { projection: { user_id: 1 } }).toArray();
  for (const partner of active) await notifyPartner(partner, { title: `New material: ${title}`, body: 'Find it under Marketing materials.', link: '/partner/materials' });
  const { _id, created_by: _by, ...out } = doc;
  return { data: out, message: 'Published. Partners see it under Marketing materials.', __status: 201 };
});

platformRoute('DELETE', '/api/v1/platform/marketing/resources/:id', MANAGE, async (ctx) => {
  const result = await col.partnerResources().deleteOne({ _id: toStr(ctx.params.id, 60) });
  if (!result.deletedCount) return missing('That resource could not be found.');
  return { ok: true, message: 'Resource removed.' };
});
