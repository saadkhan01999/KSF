/* ==========================================================================
   Platform › Commission policy (2.12.0)
   --------------------------------------------------------------------------
   The four tiers (Bronze, Silver, Gold, Platinum) and their rates by paid
   conversions in the month; the four monthly bonus milestones; and the hold
   before commission can be withdrawn. Rates and rewards never go down as a
   partner does better, which the server checks again. A saved policy
   applies to payments verified from then on: what was earned stays earned.
   ========================================================================== */

import { useEffect, useState } from 'react';
import { Gift, Save, Settings2, ShieldCheck } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useApiData } from '../../../hooks/useApi';
import { api } from '../../../services/api';
import { Alert, Button, Card, CardSkeleton, TextInput } from '../../../components/ui';
import { dateTime, number, toPaisa, toRupeeInput } from '../../../utils/format';
import type { PolicyView } from '../../../types/partner';
import { Crumbs } from '../../subscription/wallet-ui';

export default function Policy() {
  const { can, ok, fail } = useApp();
  const { data, loading, reload } = useApiData<{ data: PolicyView }>('/platform/marketing/policy');
  const manage = can('platform.marketing.manage');
  const [rates, setRates] = useState<string[]>([]);
  const [rewards, setRewards] = useState<string[]>([]);
  const [hold, setHold] = useState('14');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setRates(data.data.tiers.map((tier) => String(tier.rate)));
    setRewards(data.data.bonuses.map((bonus) => toRupeeInput(bonus.amount_paisa)));
    setHold(String(data.data.holdDays));
  }, [data]);

  const local = (): string | null => {
    const r = rates.map(Number);
    const w = rewards.map(Number);
    if (r.some((value) => !Number.isFinite(value) || value < 0 || value > 50)) return 'Each rate is between 0% and 50%.';
    if (w.some((value) => !Number.isFinite(value) || value < 0)) return 'Each reward is an amount in rupees.';
    if (r.some((value, index) => index > 0 && value < r[index - 1]) || w.some((value, index) => index > 0 && value < w[index - 1])) return 'Use non-decreasing rates and rewards.';
    const days = Number(hold);
    if (!Number.isInteger(days) || days < 0 || days > 90) return 'The hold is a whole number of days, 0 to 90.';
    return null;
  };

  const save = async () => {
    const issue = local();
    setProblem(issue);
    if (issue) return;
    setBusy(true);
    try {
      const reply = await api.put<{ message: string }>('/platform/marketing/policy', { rates: rates.map(Number), rewards: rewards.map((value) => toPaisa(value)), holdDays: Number(hold) });
      ok(reply.message);
      void reload(true);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The policy could not be saved.');
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Crumbs trail={[{ label: 'Super admin', to: '/platform' }, { label: 'Marketing', to: '/platform/marketing' }, { label: 'Commission policy' }]} separator="›" />
      <div className="page-head">
        <div>
          <h1>Commission policy</h1>
          <p className="sub">Tier rates, monthly bonuses and the hold period. Changes apply to future verified subscriptions only.</p>
        </div>
        <div className="actions">{manage && <Button variant="primary" icon={<Save size={16} />} loading={busy} onClick={() => { void save(); }} disabled={!data}>Save policy</Button>}</div>
      </div>
      {loading && !data && <CardSkeleton count={3} />}
      {data && (
        <>
          {problem && <Alert tone="danger">{problem}</Alert>}
          <div className="grid grid-2 mb-5 partner-pair">
            <Card icon={<Settings2 size={18} />} title="Commission tiers" subtitle="Applies to future verified subscriptions only" pad={false}>
              <table className="tbl policy-table">
                <thead><tr><th>Tier</th><th>Paid conversions in the month</th><th className="t-right">Rate</th></tr></thead>
                <tbody>
                  {data.data.tiers.map((tier, index) => (
                    <tr key={tier.key}>
                      <td className="t-semi">{tier.name}</td>
                      <td>{tier.to ? `${tier.from}–${tier.to}` : `${tier.from}+`}</td>
                      <td className="t-right">
                        <TextInput aria-label={`${tier.name} rate`} wrapClass="policy-input" inputMode="decimal" suffix="%" disabled={!manage}
                          value={rates[index] ?? ''} onChange={(e) => setRates((current) => current.map((value, at) => (at === index ? e.target.value.replace(/[^\d.]/g, '') : value)))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card icon={<Gift size={18} />} title="Monthly bonuses" subtitle="The highest qualifying reward per month, in PKR" pad={false}>
              <table className="tbl policy-table">
                <thead><tr><th>Paid conversions in the month</th><th className="t-right">Reward</th></tr></thead>
                <tbody>
                  {data.data.bonuses.map((bonus, index) => (
                    <tr key={bonus.conversions}>
                      <td className="t-semi">{number(bonus.conversions)}</td>
                      <td className="t-right">
                        <TextInput aria-label={`Reward at ${bonus.conversions}`} wrapClass="policy-input" inputMode="decimal" prefix="Rs" disabled={!manage}
                          value={rewards[index] ?? ''} onChange={(e) => setRewards((current) => current.map((value, at) => (at === index ? e.target.value.replace(/[^\d.]/g, '') : value)))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
          <Card icon={<ShieldCheck size={18} />} title="Payment rules">
            <div className="policy-rules">
              <ul>
                <li>Only a referred pharmacy’s first verified paid subscription qualifies, net of discounts. Trials and renewals earn nothing.</li>
                <li>The rate is the tier the partner’s paid conversions that month put them in when the payment is verified, or their own rate.</li>
                <li>A refund reverses the commission; after payout it is recovered from the partner’s next withdrawal.</li>
                <li>No automatic payment is sent. The finance desk approves each withdrawal and records the transfer reference.</li>
              </ul>
              <TextInput label="Hold period" inputMode="numeric" suffix="days" wrapClass="policy-hold" disabled={!manage} value={hold} onChange={(e) => setHold(e.target.value.replace(/\D/g, '').slice(0, 2))} hint="Commission becomes available this many days after the payment is verified." />
            </div>
            {data.data.updatedAt && <p className="t-xs t-dim mt-3">Last saved {dateTime(data.data.updatedAt)}.</p>}
          </Card>
        </>
      )}
    </>
  );
}
