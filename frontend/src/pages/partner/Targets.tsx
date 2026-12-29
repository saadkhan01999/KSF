/* ==========================================================================
   Partner › Targets & bonuses
   --------------------------------------------------------------------------
   This month's paid conversions against the target KSF set, the tier they
   put the partner in and what the next one earns, the bonus reached so far
   and the next milestone, the tier and bonus tables, and the bonuses already
   earned in past months.
   ========================================================================== */

import { Gift, Target, TrendingUp } from 'lucide-react';
import { useApiData } from '../../hooks/useApi';
import { Button, Card, CardSkeleton, EmptyState, Meter, StatCard } from '../../components/ui';
import { number, rupees } from '../../utils/format';
import type { TargetsReply } from '../../types/partner';
import { PartnerHead, monthName } from './partner-ui';

export default function Targets() {
  const { data, loading, reload } = useApiData<TargetsReply>('/partner/targets');

  return (
    <>
      <PartnerHead title="Targets & bonuses" sub="Your progress this month, your tier and the bonuses within reach." />
      {loading && !data && <CardSkeleton count={3} />}
      {!loading && !data && <EmptyState title="Your targets could not be loaded" action={<Button onClick={() => { void reload(); }}>Try again</Button>} />}
      {data && (
        <>
          <Card icon={<Target size={18} />} title={`${monthName(data.month)} target`} subtitle="Verified paid conversions this month" className="mb-5">
            <div className="target-hero">
              <strong>{number(data.conversions)} <span>/ {number(data.target)}</span></strong>
              <div className="grow">
                <Meter value={data.conversions} max={Math.max(1, data.target)} tone={data.conversions >= data.target ? undefined : 'warn'} />
                <p className="t-sm t-dim mt-2">
                  {data.target === 0 ? 'KSF has not set a monthly target for you.'
                    : data.remaining ? `${number(data.remaining)} remaining · ${data.tier.name} tier` : `Target reached · ${data.tier.name} tier`}
                </p>
              </div>
            </div>
          </Card>
          <div className="grid grid-3 mb-5 partner-cards">
            <StatCard label="Your next conversion earns" value={`${data.nextRate}%`} icon={<TrendingUp size={20} />}
              hint={data.ownRate ? 'Your own rate, set by KSF' : data.nextTier ? `${data.nextTier.toGo} more for ${data.nextTier.name} (${data.nextTier.rate}%)` : 'The top tier'} />
            <StatCard label="Estimated bonus" value={rupees(data.estimatedBonus)} icon={<Gift size={20} />} tone="gold" hint="The highest milestone reached this month" />
            <StatCard label="Next milestone" value={data.nextBonus ? rupees(data.nextBonus.amount_paisa) : '—'} tone="info"
              hint={data.nextBonus ? `At ${data.nextBonus.conversions} conversions · ${data.nextBonus.toGo} to go` : 'Every milestone reached'} />
          </div>
          <div className="grid grid-2 mb-5 partner-pair">
            <Card title="Commission tiers" subtitle="By paid conversions in the month, at the time a payment is verified" pad={false}>
              <table className="tbl">
                <thead><tr><th>Tier</th><th>Paid conversions</th><th className="t-right">Rate</th></tr></thead>
                <tbody>
                  {data.policy.tiers.map((tier) => (
                    <tr key={tier.key} className={!data.ownRate && tier.name === data.tier.name ? 'is-selected' : ''}>
                      <td className="t-semi">{tier.name}</td><td>{tier.to ? `${tier.from}–${tier.to}` : `${tier.from}+`}</td><td className="t-right">{tier.rate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card title="Monthly bonuses" subtitle="The highest one reached, added after the month and its hold" pad={false}>
              <table className="tbl">
                <thead><tr><th>Paid conversions</th><th className="t-right">Bonus</th></tr></thead>
                <tbody>
                  {data.policy.bonuses.map((bonus) => (
                    <tr key={bonus.conversions} className={data.conversions >= bonus.conversions ? 'is-selected' : ''}>
                      <td>{number(bonus.conversions)}</td><td className="t-right t-semi">{rupees(bonus.amount_paisa)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
          <Card title="Bonuses earned" subtitle="Past months" pad={false}>
            {data.history.length ? (
              <table className="tbl responsive">
                <thead><tr><th>Month</th><th className="t-right">Conversions</th><th className="t-right">Bonus</th><th>Status</th></tr></thead>
                <tbody>
                  {data.history.map((row) => (
                    <tr key={row.id}>
                      <td className="cell-title"><span className="cell-main">{monthName(row.month)}</span></td>
                      <td data-label="Conversions" className="t-right">{number(row.conversions)}</td>
                      <td data-label="Bonus" className="t-right t-semi">{rupees(row.amount_paisa)}</td>
                      <td data-label="Status">{row.status === 'paid' ? 'Paid' : 'Available to withdraw'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="card-body"><p className="t-sm t-dim">No bonus yet. Reach {number(data.policy.bonuses[0]?.conversions ?? 10)} paid conversions in a month for the first one.</p></div>}
          </Card>
        </>
      )}
    </>
  );
}
