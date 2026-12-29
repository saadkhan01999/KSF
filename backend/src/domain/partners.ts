/* ==========================================================================
   The marketing partner programme: its rules (2.12.0)
   --------------------------------------------------------------------------
   A marketing partner (a "marketer") brings pharmacies to KSF with a code of
   their own, KSF-ALI27, and earns a commission on each pharmacy's FIRST
   verified subscription payment, never on a trial and never on a renewal.

     rate        the tier for the partner's paid conversions that month, at
                 the moment the payment is verified: Bronze 10% for the 1st
                 to 5th, Silver 12% from the 6th, Gold 15% from the 16th,
                 Platinum 18% from the 31st. A partner the Super Admin gave
                 a rate of their own (above 0) earns that instead.
     hold        the commission waits HOLD days (14) before it can be paid,
                 so a refund in that time simply cancels it.
     bonus       the highest milestone reached in a month (10, 25, 50, 100
                 paid conversions), settled once the month is over.
     paying out  the partner asks for their whole available balance; the
                 Super Admin approves it and records the bank's reference.
                 Nothing is ever paid automatically.

   Everything here is pure: no database, so the web app's calculator, the
   tests and the server agree on every number.
   ========================================================================== */

export interface Tier { key: string; name: string; from: number; rate: number }
export interface Bonus { conversions: number; amount_paisa: number }
export interface Policy { tiers: Tier[]; bonuses: Bonus[]; hold_days: number }

/** The starting policy. The Super Admin changes the rates, rewards and hold. */
export const DEFAULT_POLICY: Policy = {
  tiers: [
    { key: 'bronze', name: 'Bronze', from: 1, rate: 10 },
    { key: 'silver', name: 'Silver', from: 6, rate: 12 },
    { key: 'gold', name: 'Gold', from: 16, rate: 15 },
    { key: 'platinum', name: 'Platinum', from: 31, rate: 18 }
  ],
  bonuses: [
    { conversions: 10, amount_paisa: 100_000 },
    { conversions: 25, amount_paisa: 300_000 },
    { conversions: 50, amount_paisa: 750_000 },
    { conversions: 100, amount_paisa: 1_500_000 }
  ],
  hold_days: 14
};

/** The tier for a partner's nth paid conversion of the month (n counts from 1). */
export function tierFor(policy: Pick<Policy, 'tiers'>, nth: number): Tier {
  const ordered = [...policy.tiers].sort((a, b) => a.from - b.from);
  let found = ordered[0];
  for (const tier of ordered) if (nth >= tier.from) found = tier;
  return found;
}

/** The rate for the nth conversion: the partner's own rate when they have one. */
export function rateFor(policy: Pick<Policy, 'tiers'>, nth: number, override = 0): { rate: number; tier: string } {
  if (override > 0) return { rate: override, tier: 'Own rate' };
  const tier = tierFor(policy, nth);
  return { rate: tier.rate, tier: tier.name };
}

/** Commission in paisa: whole paisa, rounded half up. */
export const commissionOn = (netPaisa: number, rate: number): number => Math.max(0, Math.round((netPaisa * rate) / 100));

/** The monthly bonus for a number of paid conversions: the highest milestone reached only. */
export function bonusFor(policy: Pick<Policy, 'bonuses'>, conversions: number): number {
  let reward = 0;
  for (const bonus of policy.bonuses) if (conversions >= bonus.conversions) reward = Math.max(reward, bonus.amount_paisa);
  return reward;
}

/** The next milestone and how far away it is, or null past the last one. */
export function nextBonus(policy: Pick<Policy, 'bonuses'>, conversions: number): { conversions: number; amount_paisa: number; toGo: number } | null {
  const next = [...policy.bonuses].sort((a, b) => a.conversions - b.conversions).find((bonus) => bonus.conversions > conversions);
  return next ? { ...next, toGo: next.conversions - conversions } : null;
}

/** Rates and rewards that never go down as a partner does better, whole numbers in range. */
export function policyProblem(policy: Policy): string | null {
  if (policy.tiers.length !== 4 || policy.bonuses.length !== 4) return 'The policy has four tiers and four bonuses.';
  for (const tier of policy.tiers) {
    if (!Number.isFinite(tier.rate) || tier.rate < 0 || tier.rate > 50) return 'A commission rate is between 0% and 50%.';
  }
  for (const bonus of policy.bonuses) {
    if (!Number.isInteger(bonus.amount_paisa) || bonus.amount_paisa < 0 || bonus.amount_paisa > 100_000_000) return 'A bonus is between Rs 0 and Rs 1,000,000.';
  }
  const rates = [...policy.tiers].sort((a, b) => a.from - b.from).map((tier) => tier.rate);
  const rewards = [...policy.bonuses].sort((a, b) => a.conversions - b.conversions).map((bonus) => bonus.amount_paisa);
  const rising = (values: number[]) => values.every((value, index) => index === 0 || value >= values[index - 1]);
  if (!rising(rates) || !rising(rewards)) return 'Use non-decreasing rates and rewards: a higher tier never earns less.';
  if (!Number.isInteger(policy.hold_days) || policy.hold_days < 0 || policy.hold_days > 90) return 'The hold period is between 0 and 90 days.';
  return null;
}

/** Where a pharmacy heard about KSF: the ?src / utm_source of the link, or a code typed by hand. */
export const SOURCES: Record<string, string> = {
  link: 'Link', qr: 'QR code', manual: 'Manual code', whatsapp: 'WhatsApp', facebook: 'Facebook',
  email: 'Email', counter: 'Counter poster', visit: 'Field visit'
};

/** A source the programme knows, or the fallback: 'link' for ?ref=, 'manual' for a code typed in. */
export const normaliseSource = (raw: unknown, fallback = 'link'): string => {
  const value = String(raw ?? '').trim().toLowerCase();
  return value in SOURCES ? value : fallback;
};

export const LEAD_STAGES = ['new', 'contacted', 'interested', 'demo', 'not-interested', 'registered'] as const;
export const LEAD_SOURCES = ['visit', 'whatsapp', 'facebook', 'email', 'counter', 'referral', 'other'] as const;
export const RESOURCE_KINDS = ['video', 'brochure', 'banner', 'guide', 'other'] as const;
export const PAYOUT_KINDS = ['bank', 'easypaisa', 'jazzcash'] as const;

/** "UBL •••• 4028", "Easypaisa •••• 1132": the last four digits only. */
export function maskAccount(method: { kind: string; bank_name: string | null; account: string }): string {
  const digits = String(method.account ?? '').replace(/\s+/g, '');
  const last = digits.slice(-4);
  const label = method.kind === 'bank' ? (method.bank_name || 'Bank') : method.kind === 'easypaisa' ? 'Easypaisa' : 'JazzCash';
  return `${label} •••• ${last}`;
}

/** "Hira Malik" → "Hira M." for the leaderboard other partners see. */
export function shortPartnerName(name: string): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? 'Partner';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/** The month of a date, as YYYY-MM, in Pakistan time (a payment at 1 a.m. on the 1st is that month's). */
export const monthOf = (iso: string): string => new Date(new Date(iso).getTime() + 5 * 3_600_000).toISOString().slice(0, 7);

/** The first moment of a YYYY-MM month in Pakistan time, as an ISO instant, and of the month after. */
export function monthBounds(month: string): { from: string; to: string } {
  const [year, mon] = month.split('-').map(Number);
  const from = new Date(Date.UTC(year, mon - 1, 1) - 5 * 3_600_000).toISOString();
  const to = new Date(Date.UTC(year, mon, 1) - 5 * 3_600_000).toISOString();
  return { from, to };
}

/** The three short questions every partner answers before sharing their code. */
export const TRAINING = [
  {
    key: 'introduce', title: 'Introduce KSF',
    question: 'A pharmacy owner asks what KSF does for them. What is the best opening?',
    right: 'Ask how they track medicine expiry, then show a stock check.',
    wrong: 'Promise them guaranteed extra profit.',
    why: 'Start from a problem they already have. KSF never promises profit; it shows stock, expiry and sales clearly.'
  },
  {
    key: 'responsibly', title: 'Share responsibly',
    question: 'How do you share your code?',
    right: 'Tell them you earn a reward, and keep their details only with their permission.',
    wrong: 'Send the link to as many numbers as possible, unasked.',
    why: 'Be open that you are paid for referrals. Unasked messages break trust, and contact details are stored only with consent.'
  },
  {
    key: 'commission', title: 'Explain commission',
    question: 'When do you earn a commission?',
    right: 'Only on the first verified payment, after the hold. A trial earns nothing.',
    wrong: 'As soon as a pharmacy starts its free trial.',
    why: 'Commission is a share of the first paid subscription, net of discounts, released after the hold. Renewals and trials earn nothing.'
  }
] as const;
