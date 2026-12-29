/* ==========================================================================
   Pieces every partner portal screen shares (2.12.0)
   --------------------------------------------------------------------------
   The page header with the date, the partner's code (one tap copies it) and
   the follow-ups due; the Share referral dialog (link, WhatsApp, e-mail);
   "How it works", which explains the real flow and works out a commission on
   the partner's own current rate; and the status pills and labels.
   ========================================================================== */

import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CirclePlay, Copy, Mail, MessageCircle, Share2, Check, Gift, BadgeCheck, Wallet, Landmark, Store } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { usePartner } from '../../context/PartnerContext';
import { Badge, Button, Modal, TextInput } from '../../components/ui';
import { CopyField } from '../../components/account-ui';
import { number, rupees, toPaisa } from '../../utils/format';
import type { CommissionStatus, LeadStage, PartnerStatus, PolicyView, ReferralStatus, WithdrawalStatus } from '../../types/partner';

/* ---------------------------------------------------------------- labels */

export const SOURCE_LABELS: Record<string, string> = {
  link: 'Link', qr: 'QR code', manual: 'Manual code', whatsapp: 'WhatsApp', facebook: 'Facebook',
  email: 'Email', counter: 'Counter poster', visit: 'Field visit'
};
export const sourceLabel = (key: string | null | undefined): string => (key ? SOURCE_LABELS[key] ?? key : '—');

export const STAGE_LABELS: Record<LeadStage, string> = {
  new: 'New', contacted: 'Contacted', interested: 'Interested', demo: 'Demo scheduled', 'not-interested': 'Not interested', registered: 'Registered'
};
export const LEAD_SOURCE_LABELS: Record<string, string> = {
  visit: 'Field visit', whatsapp: 'WhatsApp', facebook: 'Facebook', email: 'Email', counter: 'Counter', referral: 'Referral', other: 'Other'
};
export const PAYOUT_LABELS: Record<string, string> = { bank: 'Bank account', easypaisa: 'Easypaisa', jazzcash: 'JazzCash' };

/** "2026-12" → "December 2026" */
export const monthName = (month: string): string =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString('en-PK', { month: 'long', year: 'numeric' });

/** Today in Pakistan, "Tue, 29 Dec 2026". */
export const todayLabel = (): string =>
  new Date().toLocaleDateString('en-PK', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' });

/** Days from now until a date, never below zero. */
export const daysUntil = (iso: string | null | undefined): number =>
  iso ? Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000)) : 0;

/* ----------------------------------------------------------------- pills */

const REFERRAL: Record<ReferralStatus, { tone: 'ok' | 'info' | 'neutral' | 'danger'; label: string }> = {
  subscribed: { tone: 'ok', label: 'Subscribed' }, trial: { tone: 'info', label: 'Trial' },
  expired: { tone: 'neutral', label: 'Expired' }, refunded: { tone: 'danger', label: 'Refunded' }
};
export const ReferralBadge = ({ status }: { status: ReferralStatus }) => <Badge tone={REFERRAL[status].tone}>{REFERRAL[status].label}</Badge>;

const COMMISSION: Record<CommissionStatus | 'trial' | 'expired', { tone: 'ok' | 'info' | 'neutral' | 'danger' | 'warn' | 'purple'; label: string }> = {
  pending: { tone: 'warn', label: 'On hold' }, available: { tone: 'ok', label: 'Available' }, reserved: { tone: 'purple', label: 'In a request' },
  paid: { tone: 'info', label: 'Paid' }, reversed: { tone: 'danger', label: 'Reversed' }, trial: { tone: 'info', label: 'Trial' },
  expired: { tone: 'neutral', label: 'Expired' }
};
export const CommissionBadge = ({ status }: { status: CommissionStatus | 'trial' | 'expired' }) =>
  <Badge tone={COMMISSION[status].tone}>{COMMISSION[status].label}</Badge>;

const WITHDRAWAL: Record<WithdrawalStatus, { tone: 'ok' | 'info' | 'danger' | 'warn'; label: string }> = {
  requested: { tone: 'warn', label: 'Requested' }, approved: { tone: 'info', label: 'Approved' },
  paid: { tone: 'ok', label: 'Paid' }, rejected: { tone: 'danger', label: 'Rejected' }
};
export const WithdrawalBadge = ({ status }: { status: WithdrawalStatus }) => <Badge tone={WITHDRAWAL[status].tone}>{WITHDRAWAL[status].label}</Badge>;

const PARTNER: Record<PartnerStatus, { tone: 'ok' | 'neutral' | 'danger' | 'warn'; label: string }> = {
  profile: { tone: 'neutral', label: 'Profile incomplete' }, pending: { tone: 'warn', label: 'Pending' },
  active: { tone: 'ok', label: 'Active' }, suspended: { tone: 'danger', label: 'Suspended' }, rejected: { tone: 'danger', label: 'Not approved' }
};
export const PartnerStatusBadge = ({ status }: { status: PartnerStatus }) => <Badge tone={PARTNER[status].tone}>{PARTNER[status].label}</Badge>;

const STAGE_TONE: Record<LeadStage, 'neutral' | 'info' | 'purple' | 'gold' | 'danger' | 'ok'> = {
  new: 'neutral', contacted: 'info', interested: 'purple', demo: 'gold', 'not-interested': 'danger', registered: 'ok'
};
export const StageBadge = ({ stage }: { stage: LeadStage }) => <Badge tone={STAGE_TONE[stage]}>{STAGE_LABELS[stage]}</Badge>;

/* ---------------------------------------------------------- copy button */

export function useCopy(): [string | null, (text: string, key?: string) => void] {
  const { ok, fail } = useApp();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string, key = text) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      ok('Copied');
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
    }).catch(() => fail(new Error('Copying is blocked in this browser. Select the text and copy it instead.')));
  };
  return [copied, copy];
}

/* ------------------------------------------------------------ share text */

export function shareMessage(code: string, link: string, name?: string | null): string {
  return `Assalam-o-alaikum! I'd like to introduce KSF Pharmacy, a simple system for stock, expiry dates, sales and staff. `
    + `Your pharmacy gets 15 days of the full system free, no card needed.\n\nRegister here: ${link}\nReferral code: ${code}`
    + (name ? `\n\n${name}, KSF partner` : '');
}

/** The link with where it was shared and the campaign it belongs to. */
export function taggedLink(link: string, source?: string, campaign?: string): string {
  try {
    const url = new URL(link);
    if (source) url.searchParams.set('src', source);
    if (campaign) url.searchParams.set('utm_campaign', campaign.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
    return url.toString();
  } catch {
    return link;
  }
}

/* ---------------------------------------------------------- page header */

export function PartnerHead({ title, sub, actions }: { title: string; sub: ReactNode; actions?: ReactNode }) {
  const { me } = usePartner();
  const [sharing, setSharing] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [copied, copy] = useCopy();
  const code = me?.data.code;
  const due = me?.stats.followUpsDue ?? 0;
  const active = me?.data.status === 'active';

  return (
    <>
      <div className="page-head partner-head">
        <div>
          <h1>{title}</h1>
          <p className="sub">{sub}</p>
        </div>
        <div className="actions">
          {actions}
          <Button variant="outline" icon={<CirclePlay size={16} />} onClick={() => setExplaining(true)}>How it works</Button>
          {active && code && <Button variant="primary" icon={<Share2 size={16} />} onClick={() => setSharing(true)}>Share referral</Button>}
        </div>
      </div>
      <div className="partner-meta" aria-label="Today">
        <span className="partner-meta-date">{todayLabel()}</span>
        {code && (
          <button type="button" className="partner-code-chip" onClick={() => copy(code, 'code')} aria-label={`Copy your code ${code}`}>
            Copy code · <strong>{code}</strong> {copied === 'code' ? <Check size={14} /> : <Copy size={14} />}
          </button>
        )}
        {active && (
          <Link to="/partner/follow-ups" className={`partner-due ${due ? 'is-due' : ''}`}>
            <CalendarClock size={15} aria-hidden="true" /> {due ? `${number(due)} follow-up${due === 1 ? '' : 's'} due` : 'No follow-ups due'}
          </Link>
        )}
        {me?.data.status === 'suspended' && <Badge tone="danger">Account suspended</Badge>}
      </div>
      {sharing && code && me?.data.link && <ShareDialog code={code} link={me.data.link} name={me.data.name} onClose={() => setSharing(false)} />}
      {explaining && me && <HowItWorks policy={me.policy} nextRate={me.stats.nextRate} conversions={me.stats.conversions} onClose={() => setExplaining(false)} />}
    </>
  );
}

/* ---------------------------------------------------------- share dialog */

export function ShareDialog({ code, link, name, onClose }: { code: string; link: string; name?: string | null; onClose: () => void }) {
  const [copied, copy] = useCopy();
  const whatsappLink = taggedLink(link, 'whatsapp');
  const emailLink = taggedLink(link, 'email');
  const message = shareMessage(code, whatsappLink, name);
  return (
    <Modal
      open onClose={onClose} size="md" icon={<Share2 />} title="Share your referral"
      subtitle="Pharmacies that register through your link or code are credited to you."
      footer={<Button variant="outline" onClick={onClose}>Done</Button>}
    >
      <div className="col" style={{ gap: 16 }}>
        <CopyField label="Your referral link" value={link} />
        <CopyField label="Your referral code" value={code} hint="For pharmacies that type it on the sign-up page." />
        <div className="share-buttons">
          <a className="btn btn-secondary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={16} /> WhatsApp
          </a>
          <a
            className="btn btn-secondary"
            href={`mailto:?subject=${encodeURIComponent('KSF Pharmacy: 15 days free')}&body=${encodeURIComponent(shareMessage(code, emailLink, name))}`}
          >
            <Mail size={16} /> E-mail
          </a>
          <Button variant="secondary" icon={copied === 'msg' ? <Check size={16} /> : <Copy size={16} />} onClick={() => copy(message, 'msg')}>Copy message</Button>
        </div>
        <p className="t-sm t-dim">
          A QR code, a counter poster and campaign links are under <Link to="/partner/materials" onClick={onClose}>Marketing materials</Link>.
        </p>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------- how it works */

export function commissionFor(policy: PolicyView, nth: number, firstPaymentPaisa: number, override = 0) {
  const tier = [...policy.tiers].sort((a, b) => a.from - b.from).filter((row) => nth >= row.from).pop() ?? policy.tiers[0];
  const rate = override > 0 ? override : tier.rate;
  return { rate, tier: override > 0 ? 'Own rate' : tier.name, amount: Math.max(0, Math.round((firstPaymentPaisa * rate) / 100)) };
}

export function HowItWorks({ policy, nextRate, conversions, onClose }: { policy: PolicyView; nextRate: number; conversions: number; onClose: () => void }) {
  const [price, setPrice] = useState('1500');
  const paisa = toPaisa(price);
  const amount = Math.max(0, Math.round((paisa * nextRate) / 100));
  const steps = useMemo(() => [
    { icon: <Share2 size={18} />, title: 'Share your link or code', body: 'On WhatsApp, at the counter, on a visit. Each share can carry where it was shared, so you can see what works.' },
    { icon: <Store size={18} />, title: 'The pharmacy registers', body: 'It is credited to you and starts 15 days of the full system, free. Trials earn nothing yet.' },
    { icon: <BadgeCheck size={18} />, title: 'Its first payment is verified', body: `You earn your tier’s rate on the first paid subscription, net of discounts. Renewals earn nothing. The commission is held ${policy.holdDays} days in case of a refund.` },
    { icon: <Wallet size={18} />, title: 'It becomes available', body: 'After the hold it is yours to withdraw. A refund before payout reverses it; after payout it is taken off your next withdrawal.' },
    { icon: <Landmark size={18} />, title: 'You request a withdrawal', body: 'One full-balance request at a time, to the destination KSF Finance approved. Finance approves it and records the transfer reference.' },
    { icon: <Gift size={18} />, title: 'Bonuses at month end', body: 'Reach a milestone in a month and the highest one you reached is added once the month and its hold have passed.' }
  ], [policy.holdDays]);

  return (
    <Modal
      open onClose={onClose} size="lg" icon={<CirclePlay />} title="How the partner programme works"
      subtitle="The real rules, from KSF’s current commission policy."
      footer={<Button variant="primary" onClick={onClose}>Got it</Button>}
    >
      <div className="how-grid">
        <ol className="how-steps">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="how-step-icon" aria-hidden="true">{step.icon}</span>
              <span>
                <strong>{index + 1}. {step.title}</strong>
                <span>{step.body}</span>
              </span>
            </li>
          ))}
        </ol>
        <aside className="how-calc">
          <h4>Your next commission</h4>
          <p className="t-sm t-dim">You have {number(conversions)} paid conversion{conversions === 1 ? '' : 's'} this month, so your next one earns <strong>{nextRate}%</strong>.</p>
          <TextInput label="First subscription payment" prefix="Rs" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))} />
          <div className="how-calc-result">
            <span>You would earn</span>
            <strong>{rupees(amount)}</strong>
          </div>
          <table className="tbl how-tiers">
            <thead><tr><th>Tier</th><th>Paid this month</th><th className="t-right">Rate</th></tr></thead>
            <tbody>
              {policy.tiers.map((tier) => (
                <tr key={tier.key}><td>{tier.name}</td><td>{tier.to ? `${tier.from}–${tier.to}` : `${tier.from}+`}</td><td className="t-right">{tier.rate}%</td></tr>
              ))}
            </tbody>
          </table>
        </aside>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ money card */

export function MoneyCards({ money, onPaid }: { money: { total: number; pending: number; available: number; paid: number }; onPaid?: () => void }) {
  return (
    <div className="grid grid-4 mb-5 partner-cards">
      <MoneyCard label="Total commission" value={money.total} hint="After reversals · all time" tone="brand" />
      <MoneyCard label="Pending" value={money.pending} hint="On hold" tone="warn" />
      <MoneyCard label="Available" value={money.available} hint="Eligible for payout" tone="brand" />
      <MoneyCard label="Paid" value={money.paid} hint={onPaid ? <button type="button" className="link-button" onClick={onPaid}>View transfers</button> : 'Transferred to you'} tone="info" />
    </div>
  );
}

function MoneyCard({ label, value, hint, tone }: { label: string; value: number; hint: ReactNode; tone: 'brand' | 'warn' | 'info' }) {
  return (
    <div className={`stat tone-${tone}`}>
      <div className="stat-top"><span className="stat-label">{label}</span></div>
      <div className="stat-value">{rupees(value)}</div>
      <div className="stat-foot"><span className="t-xs t-dim">{hint}</span></div>
    </div>
  );
}
