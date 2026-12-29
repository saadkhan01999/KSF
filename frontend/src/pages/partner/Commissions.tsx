/* ==========================================================================
   Partner › Commissions
   --------------------------------------------------------------------------
   One line per pharmacy whose first payment was verified: the date, plan,
   net payment, the rate and tier it earned, when it is released after the
   hold, the commission, and where it stands (on hold, available, in a
   withdrawal request, paid or reversed). Filter by status, export.
   ========================================================================== */

import { useState } from 'react';
import { Coins, Download } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApiData } from '../../hooks/useApi';
import { Button, EmptyState, Segmented, TableSkeleton } from '../../components/ui';
import { date, downloadCsv, rupees } from '../../utils/format';
import type { Balances, PartnerCommissionRow, PolicyView } from '../../types/partner';
import { CommissionBadge, MoneyCards, PartnerHead } from './partner-ui';

type Filter = 'all' | 'pending' | 'available' | 'reserved' | 'paid' | 'reversed';

export default function Commissions() {
  const navigate = useNavigate();
  const { data, loading } = useApiData<{ data: PartnerCommissionRow[]; rate: number | null; holdDays: number; policy: PolicyView }>('/partner/commissions');
  const wallet = useApiData<{ money: Balances }>('/partner/wallet');
  const [filter, setFilter] = useState<Filter>('all');
  const rows = (data?.data ?? []).filter((row) => filter === 'all' || row.status === filter);
  const rateText = data ? (data.rate ? `${data.rate}% (your own rate)` : `${data.policy.tiers.map((tier) => tier.rate).join('–')}% by tier`) : '';

  const exportRows = () => downloadCsv('ksf-commissions', rows.map((row) => ({
    verified: row.verifiedAt.slice(0, 10), pharmacy: row.pharmacy, plan: row.plan ?? '', invoice: row.invoiceNo ?? '',
    net_payment_rs: (row.net - row.refunded) / 100, rate_percent: row.rate, tier: row.tier, commission_rs: row.amount / 100,
    releases: row.releaseAt.slice(0, 10), status: row.status
  })));

  return (
    <>
      <PartnerHead
        title="Commissions"
        sub={data ? `${rateText} of the first net subscription payment · ${data.holdDays}-day hold · no renewals` : 'Commission on each referred pharmacy’s first payment.'}
        actions={<Button variant="outline" icon={<Download size={16} />} onClick={exportRows} disabled={!rows.length}>Export</Button>}
      />
      {wallet.data && <MoneyCards money={wallet.data.money} onPaid={() => navigate('/partner/payouts')} />}
      <div className="toolbar">
        <Segmented<Filter>
          label="Status" value={filter} onChange={setFilter}
          options={[{ value: 'all', label: 'All' }, { value: 'pending', label: 'On hold' }, { value: 'available', label: 'Available' }, { value: 'reserved', label: 'Requested' }, { value: 'paid', label: 'Paid' }, { value: 'reversed', label: 'Reversed' }]}
        />
      </div>
      <div className="table-wrap">
        {loading && !data ? <TableSkeleton rows={5} columns={6} /> : !rows.length ? (
          <EmptyState icon={<Coins size={28} />} title={data?.data.length ? 'Nothing with this status' : 'No commission yet'}
            message={data?.data.length ? undefined : 'Commission is earned when a pharmacy you referred makes its first paid subscription payment.'} />
        ) : (
          <div className="table-scroll">
            <table className="tbl responsive">
              <thead><tr><th>Pharmacy</th><th>Verified</th><th>Plan</th><th className="t-right">Net payment</th><th>Release</th><th className="t-right">Commission</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-title"><div className="cell-main">{row.pharmacy}</div><div className="cell-sub">{row.city ?? '—'}{row.invoiceNo ? ` · ${row.invoiceNo}` : ''}</div></td>
                    <td data-label="Verified">{date(row.verifiedAt)}</td>
                    <td data-label="Plan">{row.plan ?? '—'}</td>
                    <td data-label="Net payment" className="t-right">{rupees(row.net - row.refunded)}{row.refunded ? <div className="cell-sub">{rupees(row.refunded)} refunded</div> : null}</td>
                    <td data-label="Release">{date(row.releaseAt)}</td>
                    <td data-label="Commission" className="t-right"><span className="t-semi">{rupees(row.amount)}</span><div className="cell-sub">{row.rate}% · {row.tier}</div></td>
                    <td data-label="Status"><CommissionBadge status={row.status} />{row.reversalReason && <div className="cell-sub">{row.reversalReason}</div>}{row.clawback > 0 && <div className="cell-sub">{rupees(row.clawback)} to recover</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
