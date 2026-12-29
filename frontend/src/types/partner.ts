/* The marketing partner programme (2.12.0): what the partner portal and the
   Super Admin's Marketing pages read from the server. Money is whole paisa. */

export type PartnerStatus = 'profile' | 'pending' | 'active' | 'suspended' | 'rejected';
export type ReferralStatus = 'subscribed' | 'trial' | 'expired' | 'refunded';
export type CommissionStatus = 'pending' | 'available' | 'paid' | 'reversed' | 'reserved';
export type WithdrawalStatus = 'requested' | 'approved' | 'paid' | 'rejected';
export type LeadStage = 'new' | 'contacted' | 'interested' | 'demo' | 'not-interested' | 'registered';

export interface PayoutMethodView {
  id: string;
  kind: 'bank' | 'easypaisa' | 'jazzcash';
  title: string;
  bankName: string | null;
  /** "UBL •••• 4028" */
  destination: string;
  approved: boolean;
  /** The full number, for the finance desk only. */
  account?: string | null;
}

export interface PartnerView {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  city: string | null;
  territory: string | null;
  cnic: string | null;
  experience: string | null;
  status: PartnerStatus;
  statusReason: string | null;
  code: string | null;
  link: string | null;
  monthlyTarget: number;
  rateOverride: number;
  payoutMethods: PayoutMethodView[];
  agreedAt: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  training: { done: number; total: number; answers: Record<string, string>; completedAt: string | null; correct: string[] };
  createdAt: string;
}

export interface PolicyView {
  tiers: Array<{ key: string; name: string; from: number; to: number | null; rate: number }>;
  bonuses: Array<{ conversions: number; amount_paisa: number }>;
  holdDays: number;
  updatedAt: string | null;
}

export interface TrainingQuestion {
  key: string;
  title: string;
  question: string;
  /** Why the right answer is right, shown once answered. */
  why: string;
  options: Array<{ id: 'a' | 'b'; text: string }>;
}

export interface PartnerMe {
  data: PartnerView;
  policy: PolicyView;
  training: TrainingQuestion[];
  sources: Record<string, string>;
  stats: { conversions: number; nextRate: number; followUpsDue: number; openReview: boolean };
}

export interface Balances {
  total: number;
  pending: number;
  available: number;
  reserved: number;
  paid: number;
  owed: number;
  bonuses: number;
}

export interface ChannelRow {
  key: string;
  label: string;
  registrations: number;
  paid: number;
  commission: number;
  conversion: number;
}

export interface PartnerEventRow {
  id: string;
  partner_id: string | null;
  partner_name?: string | null;
  kind: string;
  summary: string;
  pharmacy_id: string | null;
  amount_paisa: number | null;
  actor_name: string;
  created_at: string;
}

export interface PartnerOverview {
  kpis: { registrations: number; paying: number; trials: number; trialsEndingSoon: number; conversion: number };
  money: Balances;
  monthly: Array<{ month: string; amount: number }>;
  breakdown: { subscribed: number; trial: number; expired: number; refunded: number; total: number };
  channels: ChannelRow[];
  trialsEnding: Array<{ id: string; name: string; city: string | null; trialEndsAt: string | null }>;
  followUpsDue: number;
  activity: PartnerEventRow[];
}

export interface PartnerAnalytics {
  month: string;
  report: { registrations: number; firstPayments: number; commission: number; followUpsDue: number; newLeads: number };
  funnel: Array<{ stage: LeadStage; count: number }>;
  sources: ChannelRow[];
  months: string[];
}

export interface CommissionView {
  id: string;
  status: CommissionStatus;
  reserved: boolean;
  amount: number;
  net: number;
  refunded: number;
  rate: number;
  tier: string;
  invoiceNo: string | null;
  verifiedAt: string;
  releaseAt: string;
  paidAt: string | null;
  reversalReason: string | null;
  clawback: number;
}

export interface ReferralRow {
  id: string;
  name: string;
  city: string | null;
  registeredAt: string;
  source: string;
  campaign: string | null;
  status: ReferralStatus;
  plan: string | null;
  trialEndsAt: string | null;
  pharmacyStatus: string;
  commission: CommissionView | null;
}

export interface CampaignsReply {
  code: string | null;
  link: string | null;
  channels: ChannelRow[];
  campaigns: Array<{ name: string; registrations: number; paid: number; commission: number; sources: string[] }>;
  sources: Record<string, string>;
}

export interface Lead {
  id: string;
  partner_id: string;
  pharmacy_name: string;
  area: string;
  owner_name: string | null;
  phone: string | null;
  email: string | null;
  source: string;
  stage: LeadStage;
  last_contact_at: string | null;
  next_follow_up: string | null;
  notes: string | null;
  history: Array<{ at: string; note: string; stage: string }>;
  registered_pharmacy_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PartnerCommissionRow extends CommissionView {
  pharmacyId: string;
  pharmacy: string;
  city: string | null;
  plan: string | null;
}

export interface WithdrawalRow {
  id: string;
  reference: string;
  partner_id: string;
  amount_paisa: number;
  method_id: string;
  destination: string;
  status: WithdrawalStatus;
  note: string | null;
  transfer_reference: string | null;
  requested_at: string;
  decided_at: string | null;
  paid_at: string | null;
  items: number;
  clawback_paisa: number;
  /* the Super Admin's list */
  partner?: string;
  partnerCode?: string | null;
  territory?: string | null;
  account?: { kind: string; title: string; bankName: string | null; account: string } | null;
  heldBy?: string | null;
}

export interface WalletReply {
  money: Balances;
  methods: PayoutMethodView[];
  withdrawals: WithdrawalRow[];
  canRequest: boolean;
  blocked: string | null;
  review: { reference: string } | null;
}

export interface StatementReply {
  data: WithdrawalRow;
  partner: { name: string; code: string | null; territory: string | null };
  lines: Array<{ kind: 'commission' | 'bonus' | 'clawback'; label: string; detail: string; amount: number }>;
}

export interface PayoutsReply {
  money: Balances;
  methods: PayoutMethodView[];
  eligible: Array<{ id: string; pharmacy: string; plan: string | null; amount: number; releasedAt: string; rate: number }>;
  transfers: WithdrawalRow[];
}

export interface TargetsReply {
  month: string;
  conversions: number;
  target: number;
  remaining: number;
  tier: { key: string; name: string; rate: number };
  nextRate: number;
  nextTier: { name: string; rate: number; toGo: number } | null;
  estimatedBonus: number;
  nextBonus: { conversions: number; amount_paisa: number; toGo: number } | null;
  ownRate: number | null;
  policy: PolicyView;
  history: Array<{ id: string; month: string; conversions: number; amount_paisa: number; status: 'available' | 'paid'; paid_at: string | null }>;
}

export interface LeaderboardReply {
  month: string;
  data: Array<{ rank: number; conversions: number; city: string | null; you: boolean; name: string }>;
  you: { rank: number; conversions: number } | null;
  partners: number;
}

export interface ResourceRow {
  id: string;
  title: string;
  url: string;
  kind: 'video' | 'brochure' | 'banner' | 'guide' | 'other';
  created_by_name: string;
  created_at: string;
}

/* ------------------------------------------------------------ Super Admin */

export interface PerformanceRow {
  id: string;
  name: string;
  territory: string | null;
  code: string | null;
  status: PartnerStatus;
  target: number;
  signups: number;
  paidThisMonth: number;
  payers: number;
  firstPayments: number;
  spend: number;
  commission: number;
  bonus: number;
  acquisitionCost: number;
  costPerPayer: number | null;
  contribution: number;
}

export interface MarketingOverview {
  kpis: {
    activePartners: number; pending: number; suspended: number; firstPayments: number; payers: number;
    withdrawalsAmount: number; withdrawalsOpen: number; openReviews: number; registrations: number; trials: number;
  };
  targets: Array<{ id: string; name: string; code: string | null; conversions: number; target: number }>;
  activity: PartnerEventRow[];
  performance: PerformanceRow[];
}

export interface AdminPartnerRow extends PartnerView {
  conversions: number;
  nextRate: number;
  marketingSpend: number;
  signups: number;
  openWithdrawals: number;
  openReviews: number;
  lastLoginAt: string | null;
}

export interface AdminPartnerDetail {
  data: PartnerView & { marketingSpend: number };
  money: Balances;
  referrals: Array<ReferralRow & { partnerId: string }>;
  withdrawals: WithdrawalRow[];
  reviews: ReviewRow[];
  activity: PartnerEventRow[];
  seesAccounts: boolean;
}

export interface LedgerRow extends ReferralRow {
  partnerId: string;
  partner: string;
  partnerCode: string | null;
  ledgerStatus: 'trial' | 'expired' | CommissionStatus;
}

export interface ReviewRow {
  id: string;
  reference: string;
  partner_id: string;
  kind: 'manual' | 'duplicate' | 'self-referral';
  reason: string;
  pharmacy_id: string | null;
  status: 'open' | 'cleared' | 'suspended';
  opened_by_name: string;
  opened_at: string;
  closed_at: string | null;
  note: string | null;
  partner?: string;
  partnerCode?: string | null;
  partnerStatus?: PartnerStatus | null;
  pharmacy?: string | null;
}
