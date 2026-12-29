/* ==========================================================================
   The marketing partner programme: its records (2.12.0)
   --------------------------------------------------------------------------
   The rules (tiers, bonus, hold) are in domain/partners.ts. This file keeps
   the books:

     attribution    a pharmacy that registers with a partner's code belongs
                    to that partner from then on (pharmacies.partner_id)
     commission     written when the pharmacy's first payment is verified
                    (services/subscriptions.ts recordPayment), at most once
                    per pharmacy, ever (a unique index)
     the hold       pending → available once the hold has run, read lazily
                    and by the hourly maintenance
     refunds        a refund lowers or cancels a commission not yet paid; one
                    already paid is owed back from the next withdrawal
     bonus          the month's milestone, written once every commission of
                    that month is past its hold
     withdrawals    the partner asks for their whole balance; the finance
                    desk approves and records the bank's reference. An open
                    risk review holds every payout.

   Money is whole paisa. Nothing here sends money anywhere.
   ========================================================================== */

import { randomInt } from 'node:crypto';
import { env } from '../config/env.js';
import { col, tx, s } from '../db/mongo.js';
import type { Partner, PartnerCommission, PartnerWithdrawal, Pharmacy, SubscriptionPayment } from '../db/types.js';
import { HttpError, bad, conflict, missing } from '../core/errors.js';
import { notify } from '../core/trails.js';
import { nowIso, randomUUID, toStr } from '../core/util.js';
import {
  DEFAULT_POLICY, bonusFor, commissionOn, maskAccount, monthBounds, monthOf, normaliseSource, policyProblem, rateFor,
  type Policy
} from '../domain/partners.js';

/* ------------------------------------------------------------------ policy */
export async function getPolicy(): Promise<Policy & { updated_at: string | null }> {
  const row = await col.partnerPolicy().findOne({ _id: 'policy' });
  if (!row) return { ...structuredClone(DEFAULT_POLICY), updated_at: null };
  return { tiers: row.tiers, bonuses: row.bonuses, hold_days: row.hold_days, updated_at: row.updated_at };
}

/** New rates and rewards. Thresholds stay as they are; what was earned already is never recalculated. */
export async function savePolicy(input: { rates?: unknown; rewards?: unknown; holdDays?: unknown }, byUserId: string): Promise<Policy> {
  const current = await getPolicy();
  const rates = Array.isArray(input.rates) ? input.rates.map(Number) : current.tiers.map((tier) => tier.rate);
  const rewards = Array.isArray(input.rewards) ? input.rewards.map((value) => Math.round(Number(value))) : current.bonuses.map((bonus) => bonus.amount_paisa);
  const next: Policy = {
    tiers: current.tiers.map((tier, index) => ({ ...tier, rate: Math.round((rates[index] ?? NaN) * 100) / 100 })),
    bonuses: current.bonuses.map((bonus, index) => ({ ...bonus, amount_paisa: rewards[index] ?? NaN })),
    hold_days: input.holdDays === undefined ? current.hold_days : Number(input.holdDays)
  };
  const problem = policyProblem(next);
  if (problem) bad(problem);
  await col.partnerPolicy().updateOne({ _id: 'policy' }, {
    $set: { id: 'policy', tiers: next.tiers, bonuses: next.bonuses, hold_days: next.hold_days, updated_by: byUserId, updated_at: nowIso() }
  }, { upsert: true });
  return next;
}

/* ------------------------------------------------------------------- codes */
const PARTNER_CODE = /^[A-Z0-9]{2,10}-[A-Z0-9]{2,12}$/;
export const tidyPartnerCode = (raw: unknown): string => toStr(raw, 24).trim().toUpperCase().replace(/\s+/g, '-');

/** A code no partner and no pharmacy uses: one code means one thing at registration. */
async function codeTaken(code: string, exceptPartnerId?: string): Promise<boolean> {
  const [partner, pharmacy] = await Promise.all([
    col.partners().findOne({ code, ...(exceptPartnerId ? { _id: { $ne: exceptPartnerId } } : {}) }, { projection: { _id: 1 } }),
    col.referralCodes().findOne({ code }, { projection: { _id: 1 } })
  ]);
  return !!(partner || pharmacy);
}

/** Ali Khan → KSF-ALI27. More digits once the short ones run out. */
export async function newPartnerCode(name: string): Promise<string> {
  const first = String(name ?? '').normalize('NFKD').replace(/[^A-Za-z ]/g, '').trim().split(/\s+/)[0] ?? '';
  const stem = first.toUpperCase().slice(0, 6) || 'PARTNER';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const digits = attempt < 30 ? randomInt(10, 100) : randomInt(100, 10_000);
    const code = `KSF-${stem}${digits}`;
    if (!(await codeTaken(code))) return code;
  }
  throw new HttpError(503, 'Could not find a free referral code. Please type one.');
}

/** A code the Super Admin typed, checked: shape, then that nobody else has it. */
export async function checkPartnerCode(raw: unknown, exceptPartnerId?: string): Promise<string> {
  const code = tidyPartnerCode(raw);
  if (!PARTNER_CODE.test(code)) throw new HttpError(400, 'A referral code is letters and numbers with one dash, like KSF-ALI27.', 'code');
  if (await codeTaken(code, exceptPartnerId)) throw new HttpError(409, 'Duplicate referral code: another partner or pharmacy already uses it.', 'code');
  return code;
}

/** The partner a code at registration belongs to, if it is a partner's code and they may bring pharmacies in. */
export async function partnerByCode(raw: unknown): Promise<Partner | null> {
  const code = tidyPartnerCode(raw);
  if (!code) return null;
  return col.partners().findOne({ code, status: 'active' });
}

export const partnerLink = (code: string | null): string | null => (code ? `${env.PUBLIC_APP_URL}/register?ref=${encodeURIComponent(code)}` : null);

/* ----------------------------------------------------------- who is asking */
export async function partnerOfUser(userId: string): Promise<Partner> {
  const partner = await col.partners().findOne({ user_id: userId });
  if (!partner) return missing('Your partner profile could not be found. Please contact KSF.');
  return partner;
}

/** The portal's screens: an approved partner, or one suspended who can still see what they earned. */
export async function readablePartner(userId: string): Promise<Partner> {
  const partner = await partnerOfUser(userId);
  if (partner.status !== 'active' && partner.status !== 'suspended') {
    throw new HttpError(403, partner.status === 'rejected'
      ? 'Your partner application was not approved. Please contact KSF.'
      : 'Your partner account is waiting for approval. Your dashboard opens once KSF approves it.', undefined, 'partner_not_active');
  }
  return partner;
}

/** Anything that changes something: an approved partner only. */
export async function activePartner(userId: string): Promise<Partner> {
  const partner = await readablePartner(userId);
  if (partner.status !== 'active') throw new HttpError(403, 'Your partner account is suspended. Please contact KSF.', undefined, 'partner_suspended');
  return partner;
}

/* ------------------------------------------------------------------ events */
export async function partnerEvent(entry: {
  partnerId: string | null; kind: string; summary: string; pharmacyId?: string | null; amountPaisa?: number | null; actorName?: string;
}): Promise<void> {
  const id = randomUUID();
  await col.partnerEvents().insertOne({
    _id: id, id, partner_id: entry.partnerId, kind: entry.kind, summary: entry.summary.slice(0, 300),
    pharmacy_id: entry.pharmacyId ?? null, amount_paisa: entry.amountPaisa ?? null, actor_name: entry.actorName ?? 'System', created_at: nowIso()
  }, s());
}

/** A notice for the partner alone: the platform desk never sees it. */
export async function notifyPartner(partner: Pick<Partner, 'user_id'>, note: { title: string; body?: string; severity?: string; link?: string }): Promise<void> {
  await notify(null, { type: 'partner', title: note.title, body: note.body ?? null, severity: note.severity ?? 'info', link: note.link ?? null, userId: partner.user_id, audience: 'partner' });
}

/* ----------------------------------------------------------- reference numbers */
/** WD-1001, RV-001: one counter each across the platform, never reused. */
async function nextRef(name: string, prefix: string, start: number, width: number): Promise<string> {
  const row = await col.counters().findOneAndUpdate(
    { _id: `platform:${name}` }, { $inc: { value: 1 }, $setOnInsert: { pharmacy_id: 'platform', name } },
    { upsert: true, returnDocument: 'after', ...s() }
  );
  return `${prefix}-${String(start + (row?.value ?? 1)).padStart(width, '0')}`;
}

/* -------------------------------------------------------------- attribution */
/** A Pakistani number as plain digits, 0300… however it was typed (+92 300…, 0300-…). */
export const digits = (value: string | null | undefined): string => String(value ?? '').replace(/\D/g, '').replace(/^92/, '0');

/**
 * A code typed or linked at registration. A partner's code is honoured unless
 * it is the partner signing themselves up (same e-mail or phone).
 */
export async function attributionFor(input: { code: string; email: string; mobile: string; source?: unknown; campaign?: unknown }):
  Promise<{ partner: Partner; source: string; campaign: string | null } | { blocked: true; partner: Partner } | null> {
  const partner = await partnerByCode(input.code);
  if (!partner) return null;
  const sameEmail = partner.email.toLowerCase() === input.email.toLowerCase();
  const samePhone = !!input.mobile && !!partner.phone && digits(input.mobile) === digits(partner.phone);
  if (sameEmail || samePhone) {
    await partnerEvent({ partnerId: partner.id, kind: 'self-referral', summary: `Self-referral blocked · ${input.email.replace(/(.).*@/, '$1•••@')}` });
    return { blocked: true, partner };
  }
  return { partner, source: normaliseSource(input.source, 'manual'), campaign: toStr(input.campaign, 60).replace(/[^\w .-]/g, '') || null };
}

/** The new pharmacy is on the books: tell the partner, mark a matching lead, flag a duplicate. */
export async function pharmacyRegistered(pharmacy: Pick<Pharmacy, 'id' | 'name' | 'city' | 'phone' | 'email' | 'partner_id'>): Promise<void> {
  if (!pharmacy.partner_id) return;
  const partner = await col.partners().findOne({ _id: pharmacy.partner_id });
  if (!partner) return;
  await partnerEvent({ partnerId: partner.id, kind: 'registration', summary: `New registration · ${pharmacy.name}`, pharmacyId: pharmacy.id });
  await notifyPartner(partner, {
    title: `New registration: ${pharmacy.name}`,
    body: 'A pharmacy registered with your code and started its free trial. You earn a commission when it makes its first payment.',
    link: '/partner/referrals'
  });

  /* A lead with the same phone or e-mail has become a registration. */
  const phone = digits(pharmacy.phone);
  const ors: Record<string, unknown>[] = [];
  if (phone.length >= 10) ors.push({ phone_digits: phone });
  if (pharmacy.email) ors.push({ email: pharmacy.email.toLowerCase() });
  if (ors.length) {
    await col.partnerLeads().updateMany({ partner_id: partner.id, stage: { $ne: 'registered' }, $or: ors }, {
      $set: { stage: 'registered', registered_pharmacy_id: pharmacy.id, next_follow_up: null, updated_at: nowIso() },
      $push: { history: { at: nowIso(), note: 'Registered on KSF with your code.', stage: 'registered' } }
    });
  }

  /* The same phone number as a pharmacy already on KSF: hold payouts until somebody looks. */
  if (phone.length >= 10) {
    const pattern = `${phone.slice(-10).split('').join('\\D*')}$`;
    const twin = await col.pharmacies().findOne({ _id: { $ne: pharmacy.id }, phone: { $regex: pattern } }, { projection: { name: 1 } });
    if (twin) await openReview({ partnerId: partner.id, kind: 'duplicate', pharmacyId: pharmacy.id, reason: `Possible duplicate pharmacy: ${pharmacy.name} has the same phone number as ${twin.name}.`, actor: null });
  }
}

/* --------------------------------------------------------------- commission */
/**
 * A payment went through. If it is the first one of a pharmacy a partner
 * brought in, write the commission: the tier for the partner's paid
 * conversions this month, or their own rate; on hold for the hold period.
 */
export async function creditCommission(payment: SubscriptionPayment): Promise<PartnerCommission | null> {
  if (payment.status !== 'succeeded' || payment.amount_paisa <= 0) return null;
  const pharmacy = await col.pharmacies().findOne({ _id: payment.pharmacy_id }, { projection: { partner_id: 1, name: 1 } });
  if (!pharmacy?.partner_id) return null;
  const earlier = await col.subscriptionPayments().countDocuments({
    pharmacy_id: payment.pharmacy_id, _id: { $ne: payment.id }, status: { $in: ['succeeded', 'refunded'] }, amount_paisa: { $gt: 0 },
    created_at: { $lte: payment.created_at }
  });
  if (earlier > 0) return null;
  const partner = await col.partners().findOne({ _id: pharmacy.partner_id });
  if (!partner || (partner.status !== 'active' && partner.status !== 'suspended')) return null;

  const policy = await getPolicy();
  const verifiedAt = payment.paid_at ?? nowIso();
  const { from, to } = monthBounds(monthOf(verifiedAt));
  const before = await col.partnerCommissions().countDocuments({ partner_id: partner.id, status: { $ne: 'reversed' }, verified_at: { $gte: from, $lt: to } });
  const { rate, tier } = rateFor(policy, before + 1, partner.rate_override);
  const amount = commissionOn(payment.amount_paisa, rate);
  const releaseAt = new Date(Date.parse(verifiedAt) + policy.hold_days * 86_400_000).toISOString();
  const at = nowIso();
  const id = `CM-${randomUUID().slice(0, 8).toUpperCase()}`;
  const commission: PartnerCommission = {
    _id: id, id, partner_id: partner.id, pharmacy_id: payment.pharmacy_id, payment_id: payment.id, invoice_no: payment.invoice_no ?? null,
    plan_key: payment.plan_key ?? null, plan_name: payment.plan_name ?? null, net_paisa: payment.amount_paisa, refunded_paisa: 0,
    rate, tier, amount_paisa: amount, original_amount_paisa: amount, status: policy.hold_days === 0 ? 'available' : 'pending',
    verified_at: verifiedAt, release_at: releaseAt, withdrawal_id: null, paid_at: null, reversed_at: null, reversal_reason: null,
    clawback_paisa: 0, clawback_recovered_paisa: 0, clawback_withdrawal_id: null, created_at: at, updated_at: at
  };
  try {
    await col.partnerCommissions().insertOne(commission);
  } catch (error) {
    /* Two deliveries of the same payment: the other one wrote it. */
    if ((error as { code?: number }).code === 11000) return null;
    throw error;
  }
  await partnerEvent({ partnerId: partner.id, kind: 'first-payment', summary: `First payment · ${pharmacy.name} · ${payment.plan_name ?? 'subscription'}`, pharmacyId: payment.pharmacy_id, amountPaisa: payment.amount_paisa });
  await notifyPartner(partner, {
    title: `Commission earned: Rs ${(amount / 100).toLocaleString('en-PK')}`,
    body: `${pharmacy.name} made its first payment. Your ${rate}% commission is on hold until ${releaseAt.slice(0, 10)}, then it can be withdrawn.`,
    link: '/partner/commissions'
  });
  return commission;
}

/**
 * A payment was refunded (some or all). The commission follows the net
 * amount: lowered or cancelled before it was paid, owed back after.
 */
export async function refundCommission(paymentId: string): Promise<void> {
  const commission = await col.partnerCommissions().findOne({ payment_id: paymentId });
  if (!commission || commission.status === 'reversed') return;
  const payment = await col.subscriptionPayments().findOne({ _id: paymentId }, { projection: { amount_paisa: 1, refunded_paisa: 1 } });
  if (!payment) return;
  const refunded = Math.min(payment.amount_paisa, payment.refunded_paisa ?? 0);
  const earned = commissionOn(payment.amount_paisa - refunded, commission.rate);
  const at = nowIso();
  const pharmacy = await col.pharmacies().findOne({ _id: commission.pharmacy_id }, { projection: { name: 1 } });

  if (commission.status === 'paid') {
    const owed = Math.max(0, commission.amount_paisa - earned);
    if (owed === commission.clawback_paisa) return;
    await col.partnerCommissions().updateOne({ _id: commission.id }, { $set: { refunded_paisa: refunded, clawback_paisa: owed, updated_at: at } });
    await partnerEvent({ partnerId: commission.partner_id, kind: 'clawback', summary: `Refund after payout · ${pharmacy?.name ?? commission.pharmacy_id}: Rs ${(owed / 100).toLocaleString('en-PK')} comes off your next withdrawal`, pharmacyId: commission.pharmacy_id, amountPaisa: owed });
    return;
  }

  const reversed = earned <= 0;
  await col.partnerCommissions().updateOne({ _id: commission.id }, {
    $set: {
      refunded_paisa: refunded, amount_paisa: Math.max(0, earned), updated_at: at,
      ...(reversed ? { status: 'reversed', reversed_at: at, reversal_reason: 'The payment was refunded.' } : {})
    }
  });
  await partnerEvent({
    partnerId: commission.partner_id, kind: reversed ? 'reversed' : 'adjusted', pharmacyId: commission.pharmacy_id, amountPaisa: commission.amount_paisa - Math.max(0, earned),
    summary: reversed ? `Commission reversed · ${pharmacy?.name ?? ''}: the payment was refunded` : `Commission lowered · ${pharmacy?.name ?? ''}: part of the payment was refunded`
  });
  const partner = await col.partners().findOne({ _id: commission.partner_id }, { projection: { user_id: 1 } });
  if (partner) {
    await notifyPartner(partner, {
      title: reversed ? 'A commission was reversed' : 'A commission was lowered', severity: 'warn', link: '/partner/commissions',
      body: `${pharmacy?.name ?? 'A pharmacy'} was refunded, so the commission on its first payment ${reversed ? 'no longer applies' : `is now Rs ${(earned / 100).toLocaleString('en-PK')}`}.`
    });
  }
  if (commission.withdrawal_id) await recomputeWithdrawal(commission.withdrawal_id);
}

/** The Super Admin cancels a commission not yet paid (a payment found to be fraud, say). */
export async function reverseCommission(input: { commissionId: string; reason: string; actorName: string }): Promise<void> {
  const reason = toStr(input.reason, 200).trim();
  if (reason.length < 4) bad('Say why the commission is reversed.', 'reason');
  const commission = await col.partnerCommissions().findOne({ _id: input.commissionId });
  if (!commission) missing('That commission could not be found.');
  if (commission!.status === 'paid') conflict('That commission has been paid. Refund the payment instead: the amount is then taken off the next withdrawal.');
  if (commission!.status === 'reversed') conflict('That commission is already reversed.');
  const at = nowIso();
  await col.partnerCommissions().updateOne({ _id: commission!.id }, { $set: { status: 'reversed', reversed_at: at, reversal_reason: reason, updated_at: at } });
  await partnerEvent({ partnerId: commission!.partner_id, kind: 'reversed', summary: `Commission reversed by KSF: ${reason}`, pharmacyId: commission!.pharmacy_id, amountPaisa: commission!.amount_paisa, actorName: input.actorName });
  const partner = await col.partners().findOne({ _id: commission!.partner_id }, { projection: { user_id: 1 } });
  if (partner) await notifyPartner(partner, { title: 'A commission was reversed', body: reason, severity: 'warn', link: '/partner/commissions' });
  if (commission!.withdrawal_id) await recomputeWithdrawal(commission!.withdrawal_id);
}

/* ------------------------------------------------------- the hold and bonus */
/** Commissions past their hold become available; finished months earn their bonus. */
export async function settle(partnerId?: string): Promise<void> {
  const at = nowIso();
  const scope = partnerId ? { partner_id: partnerId } : {};
  await col.partnerCommissions().updateMany({ ...scope, status: 'pending', release_at: { $lte: at } }, { $set: { status: 'available', updated_at: at } });

  /* A month's bonus is written once the month is over and every commission in it is past its hold. */
  const policy = await getPolicy();
  const months = await col.partnerCommissions().aggregate<{ _id: { partner: string; month: string }; n: number }>([
    { $match: { ...scope, status: { $ne: 'reversed' } } },
    { $group: { _id: { partner: '$partner_id', month: { $dateToString: { format: '%Y-%m', date: { $toDate: '$verified_at' }, timezone: 'Asia/Karachi' } } }, n: { $sum: 1 } } }
  ]).toArray();
  const now = Date.now();
  for (const row of months) {
    const settledAt = Date.parse(monthBounds(row._id.month).to) + policy.hold_days * 86_400_000;
    if (settledAt > now) continue;
    const reward = bonusFor(policy, row.n);
    if (reward <= 0) continue;
    const id = `BN-${row._id.partner}-${row._id.month}`;
    const written = await col.partnerBonuses().updateOne({ partner_id: row._id.partner, month: row._id.month }, {
      $setOnInsert: { _id: id, id, conversions: row.n, amount_paisa: reward, status: 'available', withdrawal_id: null, paid_at: null, created_at: at, updated_at: at }
    }, { upsert: true }).catch((error: { code?: number }) => { if (error.code === 11000) return null; throw error; });
    if (written?.upsertedCount) {
      await partnerEvent({ partnerId: row._id.partner, kind: 'bonus', summary: `Monthly bonus for ${row._id.month}: ${row.n} paid conversions`, amountPaisa: reward });
      const partner = await col.partners().findOne({ _id: row._id.partner }, { projection: { user_id: 1 } });
      if (partner) await notifyPartner(partner, { title: `Bonus earned: Rs ${(reward / 100).toLocaleString('en-PK')}`, body: `${row.n} paid conversions in ${row._id.month}. The bonus is ready to withdraw.`, link: '/partner/targets' });
    }
  }
}

/* ------------------------------------------------------------------ balances */
export interface Balances {
  total: number; pending: number; available: number; reserved: number; paid: number; owed: number; bonuses: number;
}

export async function balances(partnerId: string): Promise<Balances> {
  await settle(partnerId);
  const [commissions, bonuses, withdrawals] = await Promise.all([
    col.partnerCommissions().find({ partner_id: partnerId }).toArray(),
    col.partnerBonuses().find({ partner_id: partnerId }).toArray(),
    col.partnerWithdrawals().find({ partner_id: partnerId, status: { $in: ['requested', 'approved', 'paid'] } }, { projection: { status: 1, amount_paisa: 1 } }).toArray()
  ]);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const live = commissions.filter((row) => row.status !== 'reversed');
  const owed = sum(commissions.filter((row) => !row.clawback_withdrawal_id).map((row) => row.clawback_paisa - row.clawback_recovered_paisa));
  const free = sum(live.filter((row) => row.status === 'available' && !row.withdrawal_id).map((row) => row.amount_paisa))
    + sum(bonuses.filter((row) => row.status === 'available' && !row.withdrawal_id).map((row) => row.amount_paisa));
  return {
    total: sum(live.map((row) => row.amount_paisa - row.clawback_paisa)) + sum(bonuses.map((row) => row.amount_paisa)),
    pending: sum(live.filter((row) => row.status === 'pending').map((row) => row.amount_paisa)),
    available: Math.max(0, free - owed),
    reserved: sum(withdrawals.filter((row) => row.status !== 'paid').map((row) => row.amount_paisa)),
    paid: sum(withdrawals.filter((row) => row.status === 'paid').map((row) => row.amount_paisa)),
    owed: Math.max(0, owed - free),
    bonuses: sum(bonuses.map((row) => row.amount_paisa))
  };
}

/* --------------------------------------------------------------- withdrawals */
export const openReviewFor = (partnerId: string) => col.partnerReviews().findOne({ partner_id: partnerId, status: 'open' }, { projection: { _id: 1, reference: 1 } });

/** The partner asks for their whole available balance, to one approved destination. */
export async function requestWithdrawal(partner: Partner, methodId: unknown): Promise<PartnerWithdrawal> {
  if (await openReviewFor(partner.id)) throw new HttpError(409, 'Payouts are on hold while KSF reviews your account. You will be told when the review is closed.');
  if (await col.partnerWithdrawals().findOne({ partner_id: partner.id, status: { $in: ['requested', 'approved'] } }, { projection: { _id: 1 } })) {
    conflict('One full-balance request at a time: your last request is still being processed.');
  }
  const method = partner.payout_methods.find((row) => row.id === toStr(methodId, 60)) ?? (methodId ? null : partner.payout_methods.find((row) => row.approved));
  if (!method) throw new HttpError(400, 'Choose where the money goes.', 'methodId');
  if (!method.approved) throw new HttpError(400, 'That payout destination is not approved yet. Contact KSF Finance.', 'methodId');
  await settle(partner.id);

  return tx(async () => {
    /* One at a time: a transaction's operations never run side by side. */
    const commissions = await col.partnerCommissions().find({ partner_id: partner.id, status: 'available', withdrawal_id: null }, s()).toArray();
    const bonuses = await col.partnerBonuses().find({ partner_id: partner.id, status: 'available', withdrawal_id: null }, s()).toArray();
    const owing = await col.partnerCommissions().find({ partner_id: partner.id, clawback_withdrawal_id: null, $expr: { $gt: ['$clawback_paisa', '$clawback_recovered_paisa'] } }, s()).toArray();
    const clawbacks = owing.map((row) => ({ commission_id: row.id, amount_paisa: row.clawback_paisa - row.clawback_recovered_paisa }));
    const amount = commissions.reduce((total, row) => total + row.amount_paisa, 0) + bonuses.reduce((total, row) => total + row.amount_paisa, 0)
      - clawbacks.reduce((total, row) => total + row.amount_paisa, 0);
    if (amount <= 0) bad(clawbacks.length ? 'A refund after your last payout is still owed back, so nothing is available yet.' : 'Nothing is available to withdraw yet. Commissions become available after the hold.');

    const at = nowIso();
    const id = randomUUID();
    const withdrawal: PartnerWithdrawal = {
      _id: id, id, reference: await nextRef('partner-withdrawal', 'WD', 1000, 4), partner_id: partner.id, amount_paisa: amount,
      method_id: method.id, destination: maskAccount(method), status: 'requested',
      commission_ids: commissions.map((row) => row.id), bonus_ids: bonuses.map((row) => row.id), clawbacks,
      note: null, transfer_reference: null, requested_at: at, decided_at: null, decided_by: null, paid_at: null, paid_by: null,
      created_at: at, updated_at: at
    };
    await col.partnerWithdrawals().insertOne(withdrawal, s());
    /* Claimed only if still free: a second request at the same moment finds them taken. */
    const claimed = await col.partnerCommissions().updateMany({ _id: { $in: withdrawal.commission_ids }, withdrawal_id: null }, { $set: { withdrawal_id: id, updated_at: at } }, s());
    const claimedBonuses = await col.partnerBonuses().updateMany({ _id: { $in: withdrawal.bonus_ids }, withdrawal_id: null }, { $set: { withdrawal_id: id, updated_at: at } }, s());
    if (claimed.modifiedCount !== withdrawal.commission_ids.length || claimedBonuses.modifiedCount !== withdrawal.bonus_ids.length) {
      conflict('Your balance changed a moment ago. Please try again.');
    }
    if (clawbacks.length) await col.partnerCommissions().updateMany({ _id: { $in: clawbacks.map((row) => row.commission_id) } }, { $set: { clawback_withdrawal_id: id, updated_at: at } }, s());
    await partnerEvent({ partnerId: partner.id, kind: 'withdrawal', summary: `Withdrawal ${withdrawal.reference} requested to ${withdrawal.destination}`, amountPaisa: amount, actorName: partner.name });
    await notify(null, {
      type: 'marketing', severity: 'info', title: `Withdrawal to review: ${withdrawal.reference}`, audience: 'platform.finance.manage',
      body: `${partner.name} asked for Rs ${(amount / 100).toLocaleString('en-PK')} to ${withdrawal.destination}.`, link: '/platform/marketing/withdrawals'
    });
    return withdrawal;
  });
}

/** Let go of everything a withdrawal held, so it can be asked for again. */
async function release(withdrawalId: string): Promise<void> {
  const at = nowIso();
  await col.partnerCommissions().updateMany({ withdrawal_id: withdrawalId }, { $set: { withdrawal_id: null, updated_at: at } }, s());
  await col.partnerBonuses().updateMany({ withdrawal_id: withdrawalId }, { $set: { withdrawal_id: null, updated_at: at } }, s());
  await col.partnerCommissions().updateMany({ clawback_withdrawal_id: withdrawalId }, { $set: { clawback_withdrawal_id: null, updated_at: at } }, s());
}

/** A refund reached a commission inside an open withdrawal: the amount follows, and nothing left means nothing to pay. */
async function recomputeWithdrawal(withdrawalId: string): Promise<void> {
  const withdrawal = await col.partnerWithdrawals().findOne({ _id: withdrawalId });
  if (!withdrawal || (withdrawal.status !== 'requested' && withdrawal.status !== 'approved')) return;
  const [commissions, bonuses] = await Promise.all([
    col.partnerCommissions().find({ withdrawal_id: withdrawalId, status: { $ne: 'reversed' } }).toArray(),
    col.partnerBonuses().find({ withdrawal_id: withdrawalId }).toArray()
  ]);
  /* A reversed commission leaves the withdrawal. */
  await col.partnerCommissions().updateMany({ withdrawal_id: withdrawalId, status: 'reversed' }, { $set: { withdrawal_id: null } });
  const amount = commissions.reduce((total, row) => total + row.amount_paisa, 0) + bonuses.reduce((total, row) => total + row.amount_paisa, 0)
    - withdrawal.clawbacks.reduce((total, row) => total + row.amount_paisa, 0);
  const at = nowIso();
  if (amount <= 0) {
    await col.partnerWithdrawals().updateOne({ _id: withdrawalId }, { $set: { status: 'rejected', amount_paisa: 0, note: 'Closed: the payments behind it were refunded.', decided_at: at, updated_at: at } });
    await release(withdrawalId);
    return;
  }
  await col.partnerWithdrawals().updateOne({ _id: withdrawalId }, { $set: { amount_paisa: amount, commission_ids: commissions.map((row) => row.id), updated_at: at } });
}

export async function decideWithdrawal(input: {
  id: string; action: 'approve' | 'reject' | 'pay'; reason?: unknown; transferReference?: unknown; actor: { id: string; name: string };
}): Promise<PartnerWithdrawal> {
  const withdrawal = await col.partnerWithdrawals().findOne({ _id: toStr(input.id, 60) });
  if (!withdrawal) return missing('That withdrawal could not be found.');
  const partner = await col.partners().findOne({ _id: withdrawal.partner_id });
  if (!partner) return missing('That partner could not be found.');
  const at = nowIso();
  const money = `Rs ${(withdrawal.amount_paisa / 100).toLocaleString('en-PK')}`;

  if (input.action === 'reject') {
    const reason = toStr(input.reason, 200).trim();
    if (reason.length < 4) throw new HttpError(400, 'Give a reason for the rejection: the partner reads it.', 'reason');
    if (withdrawal.status !== 'requested' && withdrawal.status !== 'approved') conflict(`That withdrawal is ${withdrawal.status} and cannot be rejected.`);
    await tx(async () => {
      await col.partnerWithdrawals().updateOne({ _id: withdrawal.id }, { $set: { status: 'rejected', note: reason, decided_at: at, decided_by: input.actor.id, updated_at: at } }, s());
      await release(withdrawal.id);
    });
    await partnerEvent({ partnerId: partner.id, kind: 'withdrawal-rejected', summary: `Withdrawal ${withdrawal.reference} rejected: ${reason}`, amountPaisa: withdrawal.amount_paisa, actorName: input.actor.name });
    await notifyPartner(partner, { title: `Withdrawal ${withdrawal.reference} was not approved`, body: `${reason} The amount is back in your available balance.`, severity: 'warn', link: '/partner/wallet' });
  } else {
    if (await openReviewFor(partner.id)) conflict('An open risk review holds this partner’s payouts. Close the review first.');
    if (input.action === 'approve') {
      if (withdrawal.status !== 'requested') conflict(`That withdrawal is ${withdrawal.status}, not waiting for approval.`);
      await col.partnerWithdrawals().updateOne({ _id: withdrawal.id, status: 'requested' }, { $set: { status: 'approved', decided_at: at, decided_by: input.actor.id, updated_at: at } });
      await partnerEvent({ partnerId: partner.id, kind: 'withdrawal-approved', summary: `Withdrawal ${withdrawal.reference} approved`, amountPaisa: withdrawal.amount_paisa, actorName: input.actor.name });
      await notifyPartner(partner, { title: `Withdrawal ${withdrawal.reference} approved`, body: `${money} will be sent to ${withdrawal.destination}.`, link: '/partner/wallet' });
    } else {
      if (withdrawal.status !== 'approved') conflict('Approve the withdrawal before recording the transfer.');
      const reference = toStr(input.transferReference, 60).trim().toUpperCase();
      if (reference.length < 4) throw new HttpError(400, 'Enter the bank or wallet transfer reference.', 'transferReference');
      if (await col.partnerWithdrawals().findOne({ transfer_reference: reference }, { projection: { _id: 1 } })) {
        throw new HttpError(409, 'That transfer reference is already recorded against another withdrawal.', 'transferReference');
      }
      await tx(async () => {
        const moved = await col.partnerWithdrawals().updateOne({ _id: withdrawal.id, status: 'approved' }, {
          $set: { status: 'paid', transfer_reference: reference, paid_at: at, paid_by: input.actor.id, updated_at: at }
        }, s());
        if (!moved.modifiedCount) conflict('That withdrawal changed a moment ago. Please reload.');
        await col.partnerCommissions().updateMany({ withdrawal_id: withdrawal.id }, { $set: { status: 'paid', paid_at: at, updated_at: at } }, s());
        await col.partnerBonuses().updateMany({ withdrawal_id: withdrawal.id }, { $set: { status: 'paid', paid_at: at, updated_at: at } }, s());
        for (const clawback of withdrawal.clawbacks) {
          await col.partnerCommissions().updateOne({ _id: clawback.commission_id }, {
            $inc: { clawback_recovered_paisa: clawback.amount_paisa }, $set: { clawback_withdrawal_id: null, updated_at: at }
          }, s());
        }
      });
      await partnerEvent({ partnerId: partner.id, kind: 'withdrawal-paid', summary: `Withdrawal ${withdrawal.reference} paid · ref ${reference}`, amountPaisa: withdrawal.amount_paisa, actorName: input.actor.name });
      await notifyPartner(partner, { title: `Paid: ${money}`, body: `Withdrawal ${withdrawal.reference} was sent to ${withdrawal.destination}. Transfer reference ${reference}.`, link: '/partner/payouts' });
    }
  }
  return (await col.partnerWithdrawals().findOne({ _id: withdrawal.id }))!;
}

/* ------------------------------------------------------------------- reviews */
export async function openReview(input: { partnerId: string; reason: unknown; kind?: 'manual' | 'duplicate' | 'self-referral'; pharmacyId?: string | null; actor: { id: string; name: string } | null }) {
  const reason = toStr(input.reason, 300).trim();
  if (reason.length < 4) throw new HttpError(400, 'Say why the payouts are held: the partner is told a review is open.', 'reason');
  const partner = await col.partners().findOne({ _id: input.partnerId });
  if (!partner) return missing('That partner could not be found.');
  const at = nowIso();
  const id = randomUUID();
  const review = {
    _id: id, id, reference: await nextRef('partner-review', 'RV', 0, 3), partner_id: partner.id, kind: input.kind ?? 'manual', reason,
    pharmacy_id: input.pharmacyId ?? null, status: 'open' as const, opened_by: input.actor?.id ?? null, opened_by_name: input.actor?.name ?? 'KSF checks',
    opened_at: at, closed_at: null, closed_by: null, note: null
  };
  await col.partnerReviews().insertOne(review);
  await partnerEvent({ partnerId: partner.id, kind: 'review-opened', summary: `${review.reference} opened: ${reason}`, pharmacyId: review.pharmacy_id, actorName: review.opened_by_name });
  await notifyPartner(partner, {
    title: 'Your payouts are on hold for a short review', severity: 'warn', link: '/partner/wallet',
    body: 'KSF is checking a recent registration. Your commissions keep counting; withdrawals wait until the review is closed.'
  });
  if (!input.actor) {
    await notify(null, { type: 'marketing', severity: 'warn', title: `Risk review ${review.reference}: ${partner.name}`, body: reason, audience: 'platform.marketing.manage', link: '/platform/marketing/reviews' });
  }
  return review;
}

export async function closeReview(input: { id: string; outcome: 'cleared' | 'suspended'; note?: unknown; actor: { id: string; name: string } }) {
  const review = await col.partnerReviews().findOne({ _id: toStr(input.id, 60) });
  if (!review) return missing('That review could not be found.');
  if (review.status !== 'open') conflict(`That review is already ${review.status}.`);
  const note = toStr(input.note, 300).trim() || null;
  const at = nowIso();
  await col.partnerReviews().updateOne({ _id: review.id }, { $set: { status: input.outcome, note, closed_at: at, closed_by: input.actor.id } });
  const partner = await col.partners().findOne({ _id: review.partner_id });
  if (partner && input.outcome === 'suspended') {
    await col.partners().updateOne({ _id: partner.id }, { $set: { status: 'suspended', status_reason: note ?? review.reason, updated_at: at } });
  }
  await partnerEvent({ partnerId: review.partner_id, kind: `review-${input.outcome}`, summary: `${review.reference} ${input.outcome === 'cleared' ? 'cleared' : 'closed and partner suspended'}${note ? `: ${note}` : ''}`, actorName: input.actor.name });
  if (partner) {
    await notifyPartner(partner, input.outcome === 'cleared'
      ? { title: 'Review closed: payouts are open again', body: 'Thank you for your patience. You can request a withdrawal.', link: '/partner/wallet' }
      : { title: 'Your partner account is suspended', body: note ?? 'Please contact KSF.', severity: 'critical', link: '/partner/account' });
  }
}
