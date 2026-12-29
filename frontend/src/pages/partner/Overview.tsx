/* ==========================================================================
   Partner › Overview
   --------------------------------------------------------------------------
   Registrations through the partner's code, paying pharmacies (verified
   first payments), active trials and the conversion rate; the four money
   figures; commission for the last six months; the referral breakdown;
   performance by channel; trials ending in the next seven days; and what
   happened lately. Every figure is counted from the live records.
   ========================================================================== */

import { useNavigate } from 'react-router-dom';
import { Building2, Clock3, Percent, Users, History, ChartColumn, PieChart, Radio, Hourglass } from 'lucide-react';
import { useApiData } from '../../hooks/useApi';
import { BarChart, Button, Card, CardSkeleton, DonutChart, EmptyState, StatCard } from '../../components/ui';
import { ago, date, monthLabel, number, percent, rupees } from '../../utils/format';
import type { PartnerOverview } from '../../types/partner';
import { MoneyCards, PartnerHead, daysUntil } from './partner-ui';

export default function Overview() {
  const navigate = useNavigate();
  const { data, loading, reload } = useApiData<PartnerOverview>('/partner/overview');

  return (
    <>
      <PartnerHead title="Partner overview" sub="Track registrations, first payments and commission from your referrals." />
      {loading && !data && <><CardSkeleton count={4} /><div className="mb-5" /><CardSkeleton count={4} /></>}
      {!loading && !data && <EmptyState title="Your figures could not be loaded" action={<Button onClick={() => { void reload(); }}>Try again</Button>} />}
      {data && (
        <>
          <div className="grid grid-4 mb-5 partner-cards">
            <StatCard label="Registrations" value={number(data.kpis.registrations)} icon={<Building2 size={20} />} hint="Through your partner code" onClick={() => navigate('/partner/referrals')} />
            <StatCard label="Paying pharmacies" value={number(data.kpis.paying)} icon={<Users size={20} />} tone="info" hint="Verified first payments" onClick={() => navigate('/partner/referrals?status=subscribed')} />
            <StatCard label="Active trials" value={number(data.kpis.trials)} icon={<Clock3 size={20} />} tone="gold" hint={`${number(data.kpis.trialsEndingSoon)} ending within 7 days`} onClick={() => navigate('/partner/referrals?status=trial')} />
            <StatCard label="Conversion rate" value={percent(data.kpis.conversion)} icon={<Percent size={20} />} hint={`${number(data.kpis.paying)} of ${number(data.kpis.registrations)} registrations`} />
          </div>

          <MoneyCards money={data.money} onPaid={() => navigate('/partner/payouts')} />

          <div className="grid grid-2 mb-5 partner-pair">
            <Card icon={<ChartColumn size={18} />} title="Your commission" subtitle="By first payment date · last six months"
              actions={<button type="button" className="link-button" onClick={() => navigate('/partner/commissions')}>Details →</button>}>
              <BarChart height={230} data={data.monthly.map((row) => ({ label: monthLabel(row.month), value: row.amount }))} format={(value) => rupees(value)} />
            </Card>
            <Card icon={<PieChart size={18} />} title="Referral breakdown" subtitle="All registered pharmacies">
              <DonutChart
                centreValue={number(data.breakdown.total)} centreLabel="pharmacies"
                data={[
                  { label: 'Subscribed', value: data.breakdown.subscribed },
                  { label: 'Trial', value: data.breakdown.trial },
                  { label: 'Expired', value: data.breakdown.expired },
                  { label: 'Refunded', value: data.breakdown.refunded }
                ]}
              />
              <p className="t-sm t-dim mt-4">Refunded subscriptions are excluded from your conversion rate.</p>
            </Card>
          </div>

          <div className="grid grid-2 mb-5 partner-pair">
            <Card icon={<Radio size={18} />} title="Channel performance" subtitle="Where your registrations came from" pad={false}>
              {data.channels.length ? (
                <div className="table-scroll">
                  <table className="tbl responsive">
                    <thead><tr><th>Channel</th><th className="t-right">Joined</th><th className="t-right">Paid</th><th className="t-right">Conversion</th><th className="t-right">Commission</th></tr></thead>
                    <tbody>
                      {data.channels.map((row) => (
                        <tr key={row.key}>
                          <td className="cell-title"><span className="cell-main">{row.label}</span></td>
                          <td data-label="Joined" className="t-right">{number(row.registrations)}</td>
                          <td data-label="Paid" className="t-right">{number(row.paid)}</td>
                          <td data-label="Conversion" className="t-right">{percent(row.conversion)}</td>
                          <td data-label="Commission" className="t-right t-semi">{rupees(row.commission)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <EmptyState title="No registrations yet" message="Share your link or code; each registration shows here by channel." />}
            </Card>
            <Card icon={<Hourglass size={18} />} title="Trials ending soon" subtitle="The next 7 days: a good time to call">
              {data.trialsEnding.length ? (
                <ul className="partner-list">
                  {data.trialsEnding.map((row) => (
                    <li key={row.id}>
                      <span><strong>{row.name}</strong><span className="t-dim">{row.city ?? '—'}</span></span>
                      <span className="t-right"><strong>{daysUntil(row.trialEndsAt)} day{daysUntil(row.trialEndsAt) === 1 ? '' : 's'}</strong><span className="t-dim">{date(row.trialEndsAt)}</span></span>
                    </li>
                  ))}
                </ul>
              ) : <p className="t-sm t-dim">No trial ends in the next seven days.</p>}
            </Card>
          </div>

          <Card icon={<History size={18} />} title="Recent activity" subtitle="Registrations, payments and account changes">
            {data.activity.length ? (
              <ul className="partner-feed">
                {data.activity.map((event) => (
                  <li key={event.id}>
                    <span className={`partner-feed-dot kind-${event.kind}`} aria-hidden="true" />
                    <span className="grow">{event.summary}{event.amount_paisa ? <strong> · {rupees(event.amount_paisa)}</strong> : null}</span>
                    <span className="t-xs t-dim">{ago(event.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="t-sm t-dim">Nothing yet. Your first registration will appear here.</p>}
          </Card>
        </>
      )}
    </>
  );
}
