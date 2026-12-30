/* ==========================================================================
   The marketing partner portal (2.12.0)
   --------------------------------------------------------------------------
   Everything a marketer sees after signing in: their referrals, leads and
   follow-ups, campaigns, commissions, wallet and payouts, targets, the
   leaderboard, materials, training and notices. Every number is read from
   the books in services/partners.ts; nothing here is sample data.

   A marketer who has just registered fills in their profile and waits for
   the Super Admin; until then only /partner/me, the profile and the notices
   answer.
   ========================================================================== */

import type { Filter } from 'mongodb';
import { col } from '../db/mongo.js';
import type { Partner, PartnerLead, PayoutMethod, Pharmacy } from '../db/types.js';
import { HttpError, bad, missing } from '../core/errors.js';
import { notify } from '../core/trails.js';
import { isCnic, isEmail, isPkPhone, nowIso, randomUUID, sanitiseText, toStr } from '../core/util.js';
import { partnerRoute, publicRoute, type SignedInCtx } from '../http/router.js';
import {
  LEAD_SOURCES, LEAD_STAGES, PAYOUT_KINDS, SOURCES, TRAINING, bonusFor, maskAccount, monthBounds, monthOf, nextBonus, rateFor,
  shortPartnerName, tierFor, type Policy
} from '../domain/partners.js';
import {
  activePartner, balances, digits, getPolicy, openReviewFor, partnerEvent, partnerLink, partnerOfUser, readablePartner,
  requestWithdrawal
} from '../services/partners.js';
import { listPlans, trialLength, trialPlan } from '../services/subscriptions.js';

/* ------------------------------------------------------------------ helpers */
export const pkToday = (): string => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
const thisMonth = (): string => monthOf(nowIso());
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

/** "UBL •••• 4028" for the partner. The finance desk sees the whole number. */
export const maskedMethod = (method: PayoutMethod) => ({
  id: method.id, kind: method.kind, title: method.title, bankName: method.bank_name, destination: maskAccount(method), approved: !!method.approved
});

/** Questions in a fixed order, the right answer not always first. The server keeps which one is right. */
export const trainingQuestions = () => TRAINING.map((item, index) => {
  const options = index % 2 === 0 ? [item.wrong, item.right] : [item.right, item.wrong];
  return { key: item.key, title: item.title, question: item.question, why: item.why, options: options.map((text, at) => ({ id: at === 0 ? 'a' : 'b', text })) };
});
const rightAnswer = (key: string): string | null => {
  const index = TRAINING.findIndex((item) => item.key === key);
  return index < 0 ? null : index % 2 === 0 ? 'b' : 'a';
};
const trainingDone = (partner: Partner): number => TRAINING.filter((item) => partner.training?.[item.key] === rightAnswer(item.key)).length;

export function partnerView(partner: Partner) {
  return {
    id: partner.id, name: partner.name, email: partner.email, phone: partner.phone, city: partner.city, territory: partner.territory,
    cnic: partner.cnic ? `${partner.cnic.slice(0, 5)}-•••••••-${partner.cnic.slice(-1)}` : null, experience: partner.experience,
    status: partner.status, statusReason: partner.status_reason, code: partner.code, link: partnerLink(partner.code),
    monthlyTarget: partner.monthly_target, rateOverride: partner.rate_override,
    payoutMethods: partner.payout_methods.map(maskedMethod), agreedAt: partner.agreed_at, submittedAt: partner.submitted_at,
    approvedAt: partner.approved_at,
    training: {
      done: trainingDone(partner), total: TRAINING.length, answers: partner.training ?? {}, completedAt: partner.training_completed_at,
      correct: TRAINING.filter((item) => partner.training?.[item.key] === rightAnswer(item.key)).map((item) => item.key)
    },
    createdAt: partner.created_at
  };
}

export const policyView = (policy: Policy & { updated_at?: string | null }) => ({
  tiers: [...policy.tiers].sort((a, b) => a.from - b.from).map((tier, index, all) => ({ ...tier, to: all[index + 1] ? all[index + 1].from - 1 : null })),
  bonuses: [...policy.bonuses].sort((a, b) => a.conversions - b.conversions),
  holdDays: policy.hold_days, updatedAt: policy.updated_at ?? null
});

/* ----------------------------------------------------- referred pharmacies */
export type ReferralStatus = 'subscribed' | 'trial' | 'expired' | 'refunded';

export interface ReferralRow {
  id: string; name: string; city: string | null; partnerId: string; registeredAt: string; source: string; campaign: string | null;
  status: ReferralStatus; plan: string | null; trialEndsAt: string | null; pharmacyStatus: string;
  commission: null | {
    id: string; status: string; reserved: boolean; amount: number; net: number; refunded: number; rate: number; tier: string;
    invoiceNo: string | null; verifiedAt: string; releaseAt: string; paidAt: string | null; reversalReason: string | null; clawback: number;
  };
}

/** Every pharmacy a partner brought in (or every partner's), with where it stands. */
export async function referralRows(filter: Filter<Pharmacy> = {}): Promise<ReferralRow[]> {
  const pharmacies = await col.pharmacies().find({ partner_id: { $type: 'string' }, ...filter }, {
    projection: { name: 1, city: 1, created_at: 1, partner_id: 1, partner_source: 1, partner_campaign: 1, plan_key: 1, status: 1 }
  }).sort({ created_at: -1 }).limit(5000).toArray();
  if (!pharmacies.length) return [];
  const ids = pharmacies.map((row) => row._id);
  const [trials, commissions, plans] = await Promise.all([
    col.trials().find({ pharmacy_id: { $in: ids } }, { projection: { pharmacy_id: 1, status: 1, expires_at: 1 } }).sort({ expires_at: 1 }).toArray(),
    col.partnerCommissions().find({ pharmacy_id: { $in: ids } }).toArray(),
    listPlans()
  ]);
  const planName = new Map(plans.map((plan) => [plan.key, plan.name]));
  const trialOf = new Map(trials.map((row) => [row.pharmacy_id, row]));
  const commissionOf = new Map(commissions.map((row) => [row.pharmacy_id, row]));
  const now = Date.now();
  return pharmacies.map((pharmacy) => {
    const commission = commissionOf.get(pharmacy._id);
    const trial = trialOf.get(pharmacy._id);
    const status: ReferralStatus = commission
      ? (commission.status === 'reversed' ? 'refunded' : 'subscribed')
      : trial && trial.status === 'active' && Date.parse(trial.expires_at) > now ? 'trial' : 'expired';
    return {
      id: pharmacy._id, name: pharmacy.name, city: pharmacy.city, partnerId: pharmacy.partner_id!, registeredAt: pharmacy.created_at,
      source: pharmacy.partner_source ?? 'manual', campaign: pharmacy.partner_campaign ?? null, status, pharmacyStatus: pharmacy.status,
      plan: commission?.plan_name ?? (pharmacy.plan_key ? planName.get(pharmacy.plan_key) ?? pharmacy.plan_key : null),
      trialEndsAt: trial?.expires_at ?? null,
      commission: commission ? {
        id: commission.id, status: commission.status, reserved: !!commission.withdrawal_id && commission.status !== 'paid', amount: commission.amount_paisa,
        net: commission.net_paisa, refunded: commission.refunded_paisa, rate: commission.rate, tier: commission.tier, invoiceNo: commission.invoice_no,
        verifiedAt: commission.verified_at, releaseAt: commission.release_at, paidAt: commission.paid_at, reversalReason: commission.reversal_reason,
        clawback: commission.clawback_paisa
      } : null
    };
  });
}

/** Paid conversions (first payments not reversed) in a month, per partner. */
export async function conversionsByPartner(month: string): Promise<Map<string, number>> {
  const { from, to } = monthBounds(month);
  const rows = await col.partnerCommissions().aggregate<{ _id: string; n: number }>([
    { $match: { status: { $ne: 'reversed' }, verified_at: { $gte: from, $lt: to } } },
    { $group: { _id: '$partner_id', n: { $sum: 1 } } }
  ]).toArray();
  return new Map(rows.map((row) => [row._id, row.n]));
}

const dueLeads = (partnerId: string) => col.partnerLeads().find({
  partner_id: partnerId, next_follow_up: { $ne: null, $lte: pkToday() }, stage: { $nin: ['registered', 'not-interested'] }
}).sort({ next_follow_up: 1 }).toArray();

/** The last six months, oldest first: YYYY-MM. */
function lastMonths(count: number): string[] {
  const out: string[] = [];
  const [year, month] = thisMonth().split('-').map(Number);
  for (let back = count - 1; back >= 0; back -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - back, 1));
    out.push(date.toISOString().slice(0, 7));
  }
  return out;
}

function channelTable(rows: ReferralRow[]) {
  const by = new Map<string, { registrations: number; paid: number; commission: number }>();
  for (const row of rows) {
    const entry = by.get(row.source) ?? { registrations: 0, paid: 0, commission: 0 };
    entry.registrations += 1;
    if (row.status === 'subscribed') { entry.paid += 1; entry.commission += row.commission?.amount ?? 0; }
    by.set(row.source, entry);
  }
  return [...by.entries()].map(([key, value]) => ({
    key, label: SOURCES[key] ?? key, ...value, conversion: value.registrations ? Math.round((value.paid / value.registrations) * 1000) / 10 : 0
  })).sort((a, b) => b.registrations - a.registrations);
}

/* ============================ PUBLIC WEBSITE ============================ */
/* The programme's rules as the website's page for marketers shows them: the
   tiers, the monthly bonuses and the hold, exactly as the Super Admin set
   them, and the free trial a referred pharmacy starts on. Nothing about any
   partner, pharmacy or amount earned is in it. */
publicRoute('GET', '/api/v1/public/partner-programme', async () => {
  const [policy, trial] = await Promise.all([getPolicy(), trialPlan()]);
  const rules = policyView(policy);
  return { data: { tiers: rules.tiers, bonuses: rules.bonuses, holdDays: rules.holdDays, trialDays: trialLength(trial) } };
});

/* ================================== ME ================================== */
partnerRoute('GET', '/api/v1/partner/me', async (ctx) => {
  const partner = await partnerOfUser(ctx.user.id);
  const policy = await getPolicy();
  const month = thisMonth();
  const conversions = partner.status === 'active' || partner.status === 'suspended' ? (await conversionsByPartner(month)).get(partner.id) ?? 0 : 0;
  const due = partner.status === 'active' ? (await dueLeads(partner.id)).length : 0;
  return {
    data: partnerView(partner), policy: policyView(policy), training: trainingQuestions(), sources: SOURCES,
    stats: { conversions, nextRate: rateFor(policy, conversions + 1, partner.rate_override).rate, followUpsDue: due, openReview: !!(await openReviewFor(partner.id)) }
  };
});

function readPayout(body: Record<string, unknown>): PayoutMethod {
  const kind = toStr(body.kind, 20) as PayoutMethod['kind'];
  if (!PAYOUT_KINDS.includes(kind)) throw new HttpError(400, 'Choose a bank account, Easypaisa or JazzCash.', 'payoutKind');
  const title = sanitiseText(body.title, 80);
  if (title.length < 3) throw new HttpError(400, 'Enter the account holder’s name as the bank or wallet has it.', 'payoutTitle');
  const account = toStr(body.account, 40).replace(/\s+/g, '').toUpperCase();
  let bankName: string | null = null;
  if (kind === 'bank') {
    bankName = sanitiseText(body.bankName, 60);
    if (bankName.length < 2) throw new HttpError(400, 'Enter the bank’s name.', 'payoutBank');
    if (!/^[A-Z0-9]{8,34}$/.test(account)) throw new HttpError(400, 'Enter the account number or IBAN (8 to 34 letters and digits).', 'payoutAccount');
  } else if (!isPkPhone(account)) {
    throw new HttpError(400, 'Enter the mobile wallet number, for example 0300 1234567.', 'payoutAccount');
  }
  return { id: randomUUID(), kind, title, bank_name: bankName, account, approved: 0 };
}

/** The marketer's profile: sent for review, and sent again after a rejection. */
partnerRoute('PUT', '/api/v1/partner/profile', async (ctx) => {
  const partner = await partnerOfUser(ctx.user.id);
  if (partner.status === 'active' || partner.status === 'suspended') bad('Your profile is approved. Ask KSF to change your territory or payout details.');
  const phone = toStr(ctx.body.phone, 40);
  const city = sanitiseText(ctx.body.city, 60);
  const territory = sanitiseText(ctx.body.territory, 80);
  const cnic = toStr(ctx.body.cnic, 20).trim();
  const experience = sanitiseText(ctx.body.experience, 600);
  if (!isPkPhone(phone)) throw new HttpError(400, 'Enter your mobile number, for example 0300 1234567.', 'phone');
  if (city.length < 2) throw new HttpError(400, 'Enter your city.', 'city');
  if (territory.length < 2) throw new HttpError(400, 'Enter the area you will cover, for example Lahore — Gulberg and Model Town.', 'territory');
  if (cnic && !isCnic(cnic)) throw new HttpError(400, 'Enter the CNIC as 12345-1234567-1.', 'cnic');
  const method = readPayout(ctx.body.payout ?? {});
  if (ctx.body.agree !== true) throw new HttpError(400, 'Please agree to the partner terms to continue.', 'agree');

  const at = nowIso();
  await col.partners().updateOne({ _id: partner.id }, {
    $set: {
      phone, city, territory, cnic: cnic || null, experience: experience || null, payout_methods: [method], agreed_at: at,
      status: 'pending', submitted_at: at, status_reason: null, updated_at: at
    }
  });
  await col.users().updateOne({ _id: ctx.user.id }, { $set: { phone, updated_at: at } });
  await partnerEvent({ partnerId: partner.id, kind: 'profile', summary: `${partner.name} sent their profile for review · ${territory}`, actorName: partner.name });
  await notify(null, {
    type: 'marketing', severity: 'info', title: `Partner waiting for approval: ${partner.name}`, audience: 'platform.marketing.manage',
    body: `${partner.name} (${city}) wants to cover ${territory}.`, link: '/platform/marketing/partners'
  });
  return { data: partnerView((await col.partners().findOne({ _id: partner.id }))!), message: 'Thank you. KSF will review your profile and tell you by e-mail.' };
});

/** An approved partner keeps their phone and city current. Territory and payout details go through KSF. */
partnerRoute('PATCH', '/api/v1/partner/account', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const phone = ctx.body.phone === undefined ? partner.phone : toStr(ctx.body.phone, 40);
  const city = ctx.body.city === undefined ? partner.city : sanitiseText(ctx.body.city, 60);
  if (!phone || !isPkPhone(phone)) throw new HttpError(400, 'Enter your mobile number, for example 0300 1234567.', 'phone');
  if (!city || city.length < 2) throw new HttpError(400, 'Enter your city.', 'city');
  await col.partners().updateOne({ _id: partner.id }, { $set: { phone, city, updated_at: nowIso() } });
  await col.users().updateOne({ _id: ctx.user.id }, { $set: { phone, updated_at: nowIso() } });
  return { data: partnerView((await col.partners().findOne({ _id: partner.id }))!), message: 'Saved.' };
});

/* =============================== OVERVIEW =============================== */
partnerRoute('GET', '/api/v1/partner/overview', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const [rows, money, due, events] = await Promise.all([
    referralRows({ partner_id: partner.id }),
    balances(partner.id),
    dueLeads(partner.id),
    col.partnerEvents().find({ partner_id: partner.id }).sort({ created_at: -1 }).limit(8).toArray()
  ]);
  const count = (status: ReferralStatus) => rows.filter((row) => row.status === status).length;
  const soon = Date.now() + 7 * 86_400_000;
  const trialsEnding = rows.filter((row) => row.status === 'trial' && row.trialEndsAt && Date.parse(row.trialEndsAt) <= soon)
    .sort((a, b) => (a.trialEndsAt ?? '').localeCompare(b.trialEndsAt ?? ''));
  const months = lastMonths(6);
  const commissionByMonth = new Map<string, number>();
  for (const row of rows) {
    if (row.commission && row.status === 'subscribed') {
      const key = monthOf(row.commission.verifiedAt);
      commissionByMonth.set(key, (commissionByMonth.get(key) ?? 0) + row.commission.amount);
    }
  }
  const subscribed = count('subscribed');
  return {
    kpis: {
      registrations: rows.length, paying: subscribed, trials: count('trial'), trialsEndingSoon: trialsEnding.length,
      conversion: rows.length ? Math.round((subscribed / rows.length) * 1000) / 10 : 0
    },
    money,
    monthly: months.map((month) => ({ month, amount: commissionByMonth.get(month) ?? 0 })),
    breakdown: { subscribed, trial: count('trial'), expired: count('expired'), refunded: count('refunded'), total: rows.length },
    channels: channelTable(rows),
    trialsEnding: trialsEnding.slice(0, 6).map((row) => ({ id: row.id, name: row.name, city: row.city, trialEndsAt: row.trialEndsAt })),
    followUpsDue: due.length,
    activity: events.map(({ _id, ...event }) => event)
  };
});

partnerRoute('GET', '/api/v1/partner/analytics', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const wanted = toStr(ctx.query.get('month'), 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(wanted) ? wanted : thisMonth();
  const { from, to } = monthBounds(month);
  const [rows, leads] = await Promise.all([
    referralRows({ partner_id: partner.id }),
    col.partnerLeads().find({ partner_id: partner.id }, { projection: { stage: 1, source: 1, next_follow_up: 1, created_at: 1 } }).toArray()
  ]);
  const inMonth = (iso: string | null | undefined) => !!iso && iso >= from && iso < to;
  const registered = rows.filter((row) => inMonth(row.registeredAt));
  const paid = rows.filter((row) => row.status === 'subscribed' && inMonth(row.commission?.verifiedAt));
  const endOfMonth = new Date(Date.parse(to) - 1 + 5 * 3_600_000).toISOString().slice(0, 10);
  return {
    month,
    report: {
      registrations: registered.length, firstPayments: paid.length, commission: sum(paid.map((row) => row.commission?.amount ?? 0)),
      followUpsDue: leads.filter((lead) => lead.next_follow_up && lead.next_follow_up <= endOfMonth && !['registered', 'not-interested'].includes(lead.stage)).length,
      newLeads: leads.filter((lead) => inMonth(lead.created_at)).length
    },
    funnel: LEAD_STAGES.map((stage) => ({ stage, count: leads.filter((lead) => lead.stage === stage).length })),
    sources: channelTable(registered),
    months: lastMonths(12).reverse()
  };
});

/* ============================== REFERRALS =============================== */
partnerRoute('GET', '/api/v1/partner/referrals', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const rows = await referralRows({ partner_id: partner.id });
  return { data: rows.map(({ partnerId: _partner, ...row }) => row), sources: SOURCES };
});

partnerRoute('GET', '/api/v1/partner/campaigns', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const rows = await referralRows({ partner_id: partner.id });
  const campaigns = new Map<string, { registrations: number; paid: number; commission: number; sources: Set<string> }>();
  for (const row of rows) {
    if (!row.campaign) continue;
    const entry = campaigns.get(row.campaign) ?? { registrations: 0, paid: 0, commission: 0, sources: new Set<string>() };
    entry.registrations += 1;
    entry.sources.add(SOURCES[row.source] ?? row.source);
    if (row.status === 'subscribed') { entry.paid += 1; entry.commission += row.commission?.amount ?? 0; }
    campaigns.set(row.campaign, entry);
  }
  return {
    code: partner.code, link: partnerLink(partner.code), channels: channelTable(rows),
    campaigns: [...campaigns.entries()].map(([name, value]) => ({ name, registrations: value.registrations, paid: value.paid, commission: value.commission, sources: [...value.sources] }))
      .sort((a, b) => b.registrations - a.registrations),
    sources: SOURCES
  };
});

/* ================================ LEADS ================================= */
const leadOut = ({ _id, name_key: _key, phone_digits: _digits, ...lead }: PartnerLead) => lead;
const leadKey = (name: string, area: string) => `${name}|${area}`.toLowerCase().replace(/[^a-z0-9|]+/g, ' ').replace(/\s+/g, ' ').trim();

function readLead(body: Record<string, unknown>, current?: PartnerLead) {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const pharmacyName = has('pharmacyName') ? sanitiseText(body.pharmacyName, 120) : current?.pharmacy_name ?? '';
  const area = has('area') ? sanitiseText(body.area, 80) : current?.area ?? '';
  const ownerName = has('ownerName') ? sanitiseText(body.ownerName, 80) || null : current?.owner_name ?? null;
  const phone = has('phone') ? toStr(body.phone, 40) || null : current?.phone ?? null;
  const email = has('email') ? toStr(body.email, 160).toLowerCase() || null : current?.email ?? null;
  const source = has('source') ? toStr(body.source, 20) : current?.source ?? 'visit';
  const stage = (has('stage') ? toStr(body.stage, 20) : current?.stage ?? 'new') as PartnerLead['stage'];
  const nextFollowUp = has('nextFollowUp') ? toStr(body.nextFollowUp, 10) || null : current?.next_follow_up ?? null;
  const notes = has('notes') ? sanitiseText(body.notes, 1000) || null : current?.notes ?? null;
  if (pharmacyName.length < 2) throw new HttpError(400, 'Enter the pharmacy’s name.', 'pharmacyName');
  if (area.length < 2) throw new HttpError(400, 'Enter the area or market.', 'area');
  if (phone && !isPkPhone(phone)) throw new HttpError(400, 'Enter a valid Pakistani number, for example 0300 1234567.', 'phone');
  if (email && !isEmail(email)) throw new HttpError(400, 'Enter a valid e-mail address.', 'email');
  if (!(LEAD_SOURCES as readonly string[]).includes(source)) throw new HttpError(400, 'Choose where the lead came from.', 'source');
  if (!(LEAD_STAGES as readonly string[]).includes(stage)) throw new HttpError(400, 'Choose a stage.', 'stage');
  if (nextFollowUp && !/^\d{4}-\d{2}-\d{2}$/.test(nextFollowUp)) throw new HttpError(400, 'Choose the follow-up date.', 'nextFollowUp');
  return { pharmacyName, area, ownerName, phone, email, source, stage, nextFollowUp, notes };
}

partnerRoute('GET', '/api/v1/partner/leads', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const rows = await col.partnerLeads().find({ partner_id: partner.id }).sort({ updated_at: -1 }).limit(2000).toArray();
  return { data: rows.map(leadOut), stages: LEAD_STAGES, sources: LEAD_SOURCES, today: pkToday() };
});

partnerRoute('POST', '/api/v1/partner/leads', async (ctx) => {
  const partner = await activePartner(ctx.user.id);
  if (ctx.body.consent !== true) throw new HttpError(400, 'Confirm permission to store contact information.', 'consent');
  const lead = readLead(ctx.body);
  const at = nowIso();
  const id = `LD-${randomUUID().slice(0, 8).toUpperCase()}`;
  const doc: PartnerLead = {
    _id: id, id, partner_id: partner.id, pharmacy_name: lead.pharmacyName, area: lead.area, owner_name: lead.ownerName,
    phone: lead.phone, phone_digits: lead.phone ? digits(lead.phone) : null, email: lead.email, source: lead.source, stage: lead.stage,
    last_contact_at: lead.stage === 'new' ? null : at, next_follow_up: lead.nextFollowUp, notes: lead.notes,
    history: [{ at, note: 'Lead added.', stage: lead.stage }], registered_pharmacy_id: null,
    name_key: leadKey(lead.pharmacyName, lead.area), created_at: at, updated_at: at
  };
  try {
    await col.partnerLeads().insertOne(doc);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'This lead already exists.', 'pharmacyName');
    throw error;
  }
  return { data: leadOut(doc), message: 'Lead saved.', __status: 201 };
});

async function leadOr404(partnerId: string, id: string): Promise<PartnerLead> {
  const lead = await col.partnerLeads().findOne({ _id: toStr(id, 60), partner_id: partnerId });
  if (!lead) return missing('That lead could not be found.');
  return lead;
}

partnerRoute('PATCH', '/api/v1/partner/leads/:id', async (ctx) => {
  const partner = await activePartner(ctx.user.id);
  const current = await leadOr404(partner.id, ctx.params.id);
  const lead = readLead(ctx.body, current);
  const at = nowIso();
  const set: Partial<PartnerLead> = {
    pharmacy_name: lead.pharmacyName, area: lead.area, owner_name: lead.ownerName, phone: lead.phone, phone_digits: lead.phone ? digits(lead.phone) : null,
    email: lead.email, source: lead.source, stage: lead.stage, next_follow_up: lead.nextFollowUp, notes: lead.notes,
    name_key: leadKey(lead.pharmacyName, lead.area), updated_at: at
  };
  try {
    await col.partnerLeads().updateOne({ _id: current.id }, {
      $set: set, ...(lead.stage !== current.stage ? { $push: { history: { at, note: `Moved to ${lead.stage}.`, stage: lead.stage } } } : {})
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'This lead already exists.', 'pharmacyName');
    throw error;
  }
  return { data: leadOut((await col.partnerLeads().findOne({ _id: current.id }))!), message: 'Lead updated.' };
});

/** A follow-up done: what was said, the stage now, and when to call again (or never). */
partnerRoute('POST', '/api/v1/partner/leads/:id/contact', async (ctx) => {
  const partner = await activePartner(ctx.user.id);
  const lead = await leadOr404(partner.id, ctx.params.id);
  const note = sanitiseText(ctx.body.note, 500) || 'Followed up.';
  const stage = (ctx.body.stage ? toStr(ctx.body.stage, 20) : lead.stage) as PartnerLead['stage'];
  if (!(LEAD_STAGES as readonly string[]).includes(stage)) throw new HttpError(400, 'Choose a stage.', 'stage');
  const next = toStr(ctx.body.nextFollowUp, 10) || null;
  if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new HttpError(400, 'Choose the follow-up date.', 'nextFollowUp');
  if (next && next < pkToday()) throw new HttpError(400, 'The next follow-up is today or later.', 'nextFollowUp');
  const at = nowIso();
  await col.partnerLeads().updateOne({ _id: lead.id }, {
    $set: { stage, last_contact_at: at, next_follow_up: next, updated_at: at }, $push: { history: { at, note, stage } }
  });
  return { data: leadOut((await col.partnerLeads().findOne({ _id: lead.id }))!), message: next ? `Done. Next follow-up on ${next}.` : 'Follow-up completed.' };
});

partnerRoute('DELETE', '/api/v1/partner/leads/:id', async (ctx) => {
  const partner = await activePartner(ctx.user.id);
  const lead = await leadOr404(partner.id, ctx.params.id);
  await col.partnerLeads().deleteOne({ _id: lead.id });
  return { ok: true, message: 'Lead removed.' };
});

partnerRoute('GET', '/api/v1/partner/follow-ups', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const today = pkToday();
  const week = new Date(Date.now() + 5 * 3_600_000 + 7 * 86_400_000).toISOString().slice(0, 10);
  const open = await col.partnerLeads().find({
    partner_id: partner.id, next_follow_up: { $ne: null, $lte: week }, stage: { $nin: ['registered', 'not-interested'] }
  }).sort({ next_follow_up: 1 }).toArray();
  return {
    today,
    due: open.filter((lead) => (lead.next_follow_up ?? '') <= today).map(leadOut),
    upcoming: open.filter((lead) => (lead.next_follow_up ?? '') > today).map(leadOut)
  };
});

/* ============================== COMMISSIONS ============================= */
partnerRoute('GET', '/api/v1/partner/commissions', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  await balances(partner.id);
  const rows = (await referralRows({ partner_id: partner.id })).filter((row) => row.commission);
  const policy = await getPolicy();
  return {
    data: rows.map((row) => ({
      ...row.commission!, pharmacyId: row.id, pharmacy: row.name, city: row.city, plan: row.plan,
      status: row.commission!.reserved ? 'reserved' : row.commission!.status
    })).sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt)),
    rate: partner.rate_override > 0 ? partner.rate_override : null, holdDays: policy.hold_days, policy: policyView(policy)
  };
});

/* ========================== WALLET AND PAYOUTS ========================== */
const withdrawalOut = ({ _id, commission_ids: commissions, bonus_ids: bonuses, clawbacks, ...row }: import('../db/types.js').PartnerWithdrawal) =>
  ({ ...row, items: commissions.length + bonuses.length, clawback_paisa: sum(clawbacks.map((entry) => entry.amount_paisa)) });

partnerRoute('GET', '/api/v1/partner/wallet', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const [money, withdrawals, review] = await Promise.all([
    balances(partner.id),
    col.partnerWithdrawals().find({ partner_id: partner.id }).sort({ requested_at: -1 }).limit(100).toArray(),
    openReviewFor(partner.id)
  ]);
  const open = withdrawals.find((row) => row.status === 'requested' || row.status === 'approved');
  const methods = partner.payout_methods.map(maskedMethod);
  const blocked = partner.status !== 'active' ? 'Your partner account is suspended.'
    : review ? 'Payouts are on hold while KSF reviews your account.'
      : open ? `Request ${open.reference} is being processed. One full-balance request at a time.`
        : !methods.some((method) => method.approved) ? 'Your payout destination is waiting for approval by KSF Finance.'
          : money.available <= 0 ? 'Nothing is available yet. Commissions become available after the hold.' : null;
  return { money, methods, withdrawals: withdrawals.map(withdrawalOut), canRequest: !blocked, blocked, review: review ? { reference: review.reference } : null };
});

partnerRoute('POST', '/api/v1/partner/withdrawals', async (ctx) => {
  const partner = await activePartner(ctx.user.id);
  const withdrawal = await requestWithdrawal(partner, ctx.body.methodId);
  return { data: withdrawalOut(withdrawal), message: `Request ${withdrawal.reference} sent: Rs ${(withdrawal.amount_paisa / 100).toLocaleString('en-PK')}.`, __status: 201 };
});

/** One withdrawal and everything in it: the statement a partner prints. */
partnerRoute('GET', '/api/v1/partner/withdrawals/:id', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const withdrawal = await col.partnerWithdrawals().findOne({ _id: toStr(ctx.params.id, 60), partner_id: partner.id });
  if (!withdrawal) return missing('That withdrawal could not be found.');
  const [commissions, bonuses] = await Promise.all([
    col.partnerCommissions().find({ _id: { $in: withdrawal.commission_ids } }).toArray(),
    col.partnerBonuses().find({ _id: { $in: withdrawal.bonus_ids } }).toArray()
  ]);
  const names = new Map((await col.pharmacies().find({ _id: { $in: commissions.map((row) => row.pharmacy_id) } }, { projection: { name: 1 } }).toArray())
    .map((row) => [row._id, row.name]));
  return {
    data: withdrawalOut(withdrawal),
    partner: { name: partner.name, code: partner.code, territory: partner.territory },
    lines: [
      ...commissions.map((row) => ({ kind: 'commission', label: `${names.get(row.pharmacy_id) ?? row.pharmacy_id} · ${row.plan_name ?? ''}`.trim(), detail: `${row.rate}% of Rs ${((row.net_paisa - row.refunded_paisa) / 100).toLocaleString('en-PK')}`, amount: row.amount_paisa })),
      ...bonuses.map((row) => ({ kind: 'bonus', label: `Monthly bonus · ${row.month}`, detail: `${row.conversions} paid conversions`, amount: row.amount_paisa })),
      ...withdrawal.clawbacks.map((row) => ({ kind: 'clawback', label: 'Refund after an earlier payout', detail: row.commission_id, amount: -row.amount_paisa }))
    ]
  };
});

partnerRoute('GET', '/api/v1/partner/payouts', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const money = await balances(partner.id);
  const [eligible, paid] = await Promise.all([
    col.partnerCommissions().find({ partner_id: partner.id, status: 'available', withdrawal_id: null }).sort({ release_at: 1 }).toArray(),
    col.partnerWithdrawals().find({ partner_id: partner.id, status: 'paid' }).sort({ paid_at: -1 }).limit(100).toArray()
  ]);
  const names = new Map((await col.pharmacies().find({ _id: { $in: eligible.map((row) => row.pharmacy_id) } }, { projection: { name: 1 } }).toArray()).map((row) => [row._id, row.name]));
  return {
    money, methods: partner.payout_methods.map(maskedMethod),
    eligible: eligible.map((row) => ({ id: row.id, pharmacy: names.get(row.pharmacy_id) ?? row.pharmacy_id, plan: row.plan_name, amount: row.amount_paisa, releasedAt: row.release_at, rate: row.rate })),
    transfers: paid.map(withdrawalOut)
  };
});

/* ========================= TARGETS AND LEADERBOARD ======================= */
partnerRoute('GET', '/api/v1/partner/targets', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const policy = await getPolicy();
  const month = thisMonth();
  const conversions = (await conversionsByPartner(month)).get(partner.id) ?? 0;
  const tier = tierFor(policy, Math.max(1, conversions));
  const next = rateFor(policy, conversions + 1, partner.rate_override);
  const nextTier = [...policy.tiers].sort((a, b) => a.from - b.from).find((row) => row.from > conversions + 1) ?? null;
  const bonuses = await col.partnerBonuses().find({ partner_id: partner.id }).sort({ month: -1 }).limit(12).toArray();
  return {
    month, conversions, target: partner.monthly_target, remaining: Math.max(0, partner.monthly_target - conversions),
    tier: partner.rate_override > 0 ? { key: 'own', name: 'Own rate', rate: partner.rate_override } : { key: tier.key, name: conversions ? tier.name : 'Not started', rate: tier.rate },
    nextRate: next.rate, nextTier: partner.rate_override > 0 || !nextTier ? null : { name: nextTier.name, rate: nextTier.rate, toGo: nextTier.from - conversions },
    estimatedBonus: bonusFor(policy, conversions), nextBonus: nextBonus(policy, conversions),
    ownRate: partner.rate_override > 0 ? partner.rate_override : null,
    policy: policyView(policy),
    history: bonuses.map(({ _id, ...row }) => row)
  };
});

partnerRoute('GET', '/api/v1/partner/leaderboard', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const wanted = toStr(ctx.query.get('month'), 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(wanted) ? wanted : thisMonth();
  const [counts, partners] = await Promise.all([
    conversionsByPartner(month),
    col.partners().find({ status: 'active' }, { projection: { name: 1, territory: 1, city: 1 } }).toArray()
  ]);
  const board = partners.map((row) => ({ id: row._id, conversions: counts.get(row._id) ?? 0, name: row.name, city: row.city }))
    .sort((a, b) => b.conversions - a.conversions || a.name.localeCompare(b.name));
  let rank = 0;
  let last = -1;
  const ranked = board.map((row, index) => {
    if (row.conversions !== last) { rank = index + 1; last = row.conversions; }
    return { rank, conversions: row.conversions, city: row.city, you: row.id === partner.id, name: row.id === partner.id ? 'You' : shortPartnerName(row.name) };
  });
  const mine = ranked.find((row) => row.you) ?? null;
  return { month, data: ranked.slice(0, 25), you: mine, partners: ranked.length };
});

/* ====================== MATERIALS, TRAINING, NOTICES ===================== */
partnerRoute('GET', '/api/v1/partner/resources', async (ctx) => {
  const partner = await readablePartner(ctx.user.id);
  const rows = await col.partnerResources().find({}).sort({ created_at: -1 }).limit(200).toArray();
  return { code: partner.code, link: partnerLink(partner.code), name: partner.name, phone: partner.phone, data: rows.map(({ _id, created_by: _by, ...row }) => row) };
});

partnerRoute('POST', '/api/v1/partner/training', async (ctx) => {
  const partner = await partnerOfUser(ctx.user.id);
  const key = toStr(ctx.body.key, 30);
  const answer = toStr(ctx.body.answer, 2);
  const right = rightAnswer(key);
  if (!right) throw new HttpError(400, 'That question could not be found.', 'key');
  if (answer !== 'a' && answer !== 'b') throw new HttpError(400, 'Choose an answer.', 'answer');
  const training = { ...(partner.training ?? {}), [key]: answer };
  const done = TRAINING.every((item) => training[item.key] === rightAnswer(item.key));
  await col.partners().updateOne({ _id: partner.id }, {
    $set: { training, updated_at: nowIso(), ...(done && !partner.training_completed_at ? { training_completed_at: nowIso() } : {}) }
  });
  return { correct: answer === right, done, message: answer === right ? 'Correct.' : 'Not quite. Read the guidance and try again.' };
});

const myNotices = (ctx: SignedInCtx) => ({ pharmacy_id: null, user_id: ctx.user.id });

partnerRoute('GET', '/api/v1/partner/notifications', async (ctx) => {
  await partnerOfUser(ctx.user.id);
  const filter = toStr(ctx.query.get('filter'), 10);
  const rows = await col.notifications().find({ ...myNotices(ctx), ...(filter === 'unread' ? { is_read: 0 } : {}) })
    .sort({ is_read: 1, created_at: -1 }).limit(200).toArray();
  const unread = await col.notifications().countDocuments({ ...myNotices(ctx), is_read: 0 });
  return { data: rows.map(({ _id, read_by: _readBy, audience: _audience, ...row }) => row), unread, counts: { unread, total: rows.length } };
});

partnerRoute('POST', '/api/v1/partner/notifications/:id/read', async (ctx) => {
  const result = await col.notifications().updateOne({ _id: toStr(ctx.params.id, 60), ...myNotices(ctx) }, { $set: { is_read: 1 } });
  if (!result.matchedCount) return missing('That notification could not be found.');
  return { ok: true };
});

partnerRoute('POST', '/api/v1/partner/notifications/read-all', async (ctx) => {
  const result = await col.notifications().updateMany({ ...myNotices(ctx), is_read: 0 }, { $set: { is_read: 1 } });
  return { ok: true, marked: result.modifiedCount };
});
