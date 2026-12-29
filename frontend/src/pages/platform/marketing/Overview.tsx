/* ==========================================================================
   Platform › Marketing overview (2.12.0)
   --------------------------------------------------------------------------
   Active partners (and how many wait for approval), first payments their
   pharmacies made (net of refunds), withdrawals waiting for the finance
   desk, and open risk reviews; each active partner against this month's
   target; the programme's latest events; and each partner's cost and
   contribution: first payments less marketing spend, commission and bonuses.
   ========================================================================== */

import { useNavigate } from 'react-router-dom';
import { Download, History, ShieldCheck, Target, TrendingUp, UsersRound, Wallet } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useApiData } from '../../../hooks/useApi';
import { Button, Card, CardSkeleton, EmptyState, Meter, StatCard } from '../../../components/ui';
import { ago, downloadCsv, number, rupees } from '../../../utils/format';
import type { MarketingOverview } from '../../../types/partner';
import { Crumbs } from '../../subscription/wallet-ui';

export default function Overview() {
  const navigate = useNavigate();
  const { can } = useApp();
  const { data, loading, reload } = useApiData<MarketingOverview>('/platform/marketing/overview');
  const money = can('platform.finance.view') || can('platform.marketing.view');

  const exportReport = () => data && downloadCsv('ksf-partner-performance', data.performance.map((row) => ({
    partner: row.name, code: row.code ?? '', territory: row.territory ?? '', status: row.status, signups: row.signups, paid_this_month: row.paidThisMonth,
    paying_pharmacies: row.payers, first_payments_rs: row.firstPayments / 100, marketing_spend_rs: row.spend / 100, commission_rs: row.commission / 100,
    bonuses_rs: row.bonus / 100, acquisition_cost_rs: row.acquisitionCost / 100, cost_per_payer_rs: row.costPerPayer === null ? '' : row.costPerPayer / 100,
    contribution_rs: row.contribution / 100
  })));

  return (
    <>
      <Crumbs trail={[{ label: 'Super admin', to: '/platform' }, { label: 'Marketing overview' }]} separator="›" />
      <div className="page-head">
        <div>
          <h1>Marketing overview</h1>
          <p className="sub">Monitor partner performance, acquisition costs and payout requests.</p>
        </div>
        <div className="actions">
          <Button variant="outline" icon={<UsersRound size={16} />} onClick={() => navigate('/platform/marketing/partners')}>Partners</Button>
          {money && <Button variant="primary" icon={<Wallet size={16} />} onClick={() => navigate('/platform/marketing/withdrawals')}>Review withdrawals</Button>}
        </div>
      </div>
      {loading && !data && <CardSkeleton count={4} />}
      {!loading && !data && <EmptyState title="The overview could not be loaded" action={<Button onClick={() => { void reload(); }}>Try again</Button>} />}
      {data && (
        <>
          <div className="grid grid-4 mb-5 partner-cards">
            <StatCard label="Active partners" value={number(data.kpis.activePartners)} icon={<UsersRound size={20} />}
              hint={`${number(data.kpis.pending)} awaiting approval`} onClick={() => navigate('/platform/marketing/partners?status=pending')} />
            <StatCard label="First payments" value={rupees(data.kpis.firstPayments)} icon={<TrendingUp size={20} />} tone="brand"
              hint={`All time · net of refunds · ${number(data.kpis.payers)} pharmacies`} onClick={money ? () => navigate('/platform/marketing/ledger') : undefined} />
            <StatCard label="Withdrawals to review" value={rupees(data.kpis.withdrawalsAmount)} icon={<Wallet size={20} />} tone="gold"
              hint={`${number(data.kpis.withdrawalsOpen)} open request${data.kpis.withdrawalsOpen === 1 ? '' : 's'}`} onClick={money ? () => navigate('/platform/marketing/withdrawals') : undefined} />
            <StatCard label="Open reviews" value={number(data.kpis.openReviews)} icon={<ShieldCheck size={20} />} tone="info" hint="Payout holds" onClick={() => navigate('/platform/marketing/reviews')} />
          </div>

          <div className="grid grid-2 mb-5 partner-pair">
            <Card icon={<Target size={18} />} title="Monthly targets" subtitle="Active partners · current month">
              {data.targets.length ? (
                <ul className="target-list">
                  {data.targets.map((row) => (
                    <li key={row.id}>
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <span><button type="button" className="link-button" onClick={() => navigate(`/platform/marketing/partners/${row.id}`)}>{row.name}</button>{row.code && <span className="t-xs t-dim mono"> · {row.code}</span>}</span>
                        <strong>{number(row.conversions)} / {number(row.target)}</strong>
                      </div>
                      <Meter value={row.conversions} max={Math.max(1, row.target)} tone={row.conversions >= row.target ? undefined : 'warn'} />
                    </li>
                  ))}
                </ul>
              ) : <p className="t-sm t-dim">No active partners yet.</p>}
            </Card>
            <Card icon={<History size={18} />} title="Recent activity" subtitle="Latest account and payment events"
              actions={<Button size="sm" variant="ghost" onClick={() => navigate('/platform/activity')}>View audit log →</Button>}>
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
              ) : <p className="t-sm t-dim">Nothing yet.</p>}
            </Card>
          </div>

          <Card title="Partner performance" subtitle="Contribution = first payments − marketing spend − commission − bonuses" pad={false}
            actions={<Button size="sm" variant="outline" icon={<Download size={14} />} onClick={exportReport} disabled={!data.performance.length}>Export report</Button>}>
            {data.performance.length ? (
              <div className="table-scroll">
                <table className="tbl responsive">
                  <thead><tr><th>Partner</th><th>Territory</th><th className="t-right">Signups</th><th className="t-right">Paid this month</th><th className="t-right">First payments</th><th className="t-right">Acquisition cost</th><th className="t-right">Cost per payer</th><th className="t-right">Contribution</th></tr></thead>
                  <tbody>
                    {data.performance.map((row) => (
                      <tr key={row.id}>
                        <td className="cell-title"><button type="button" className="link-button cell-main" onClick={() => navigate(`/platform/marketing/partners/${row.id}`)}>{row.name}</button><div className="cell-sub mono">{row.code ?? '—'}</div></td>
                        <td data-label="Territory">{row.territory ?? '—'}</td>
                        <td data-label="Signups" className="t-right">{number(row.signups)}</td>
                        <td data-label="Paid this month" className="t-right">{number(row.paidThisMonth)}</td>
                        <td data-label="First payments" className="t-right">{rupees(row.firstPayments)}</td>
                        <td data-label="Acquisition cost" className="t-right">{rupees(row.acquisitionCost)}</td>
                        <td data-label="Cost per payer" className="t-right">{row.costPerPayer === null ? '—' : rupees(row.costPerPayer, { decimals: true })}</td>
                        <td data-label="Contribution" className={`t-right t-semi ${row.contribution < 0 ? 't-danger' : ''}`}>{rupees(row.contribution)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState icon={<UsersRound size={28} />} title="No partners yet" message="Approve an applicant or add a partner to start." action={<Button variant="primary" onClick={() => navigate('/platform/marketing/partners')}>Go to Partners</Button>} />}
          </Card>
        </>
      )}
    </>
  );
}
