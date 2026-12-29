/* ==========================================================================
   Platform › Payment ledger (2.12.0)
   --------------------------------------------------------------------------
   Every pharmacy a partner brought in: its partner, its first payment net of
   refunds, the commission on it, when that is released, and where it stands
   (trial, expired, on hold, available, in a request, paid, reversed).
   Refunding a payment under Income reverses its commission on its own; a
   commission can also be reversed here, with a reason, before it is paid.
   ========================================================================== */

import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Undo2 } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useAction, useApiData } from '../../../hooks/useApi';
import { api } from '../../../services/api';
import { Button, ConfirmDialog, EmptyState, Pager, SearchField, SelectInput, StatCard, TableSkeleton } from '../../../components/ui';
import { date, downloadCsv, number, rupees } from '../../../utils/format';
import type { LedgerRow } from '../../../types/partner';
import { Crumbs } from '../../subscription/wallet-ui';
import { CommissionBadge, sourceLabel } from '../../partner/partner-ui';

const SIZE = 20;

export default function Ledger() {
  const { can, ok } = useApp();
  const { busy, run } = useAction();
  const { data, loading, reload } = useApiData<{ data: LedgerRow[]; totals: { net: number; commission: number } }>('/platform/marketing/ledger');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [partner, setPartner] = useState('');
  const [page, setPage] = useState(1);
  const [reversing, setReversing] = useState<LedgerRow | null>(null);
  const manage = can('platform.marketing.manage');

  const rows = useMemo(() => data?.data ?? [], [data]);
  const partners = useMemo(() => [...new Map(rows.map((row) => [row.partnerId, row.partner])).entries()], [rows]);
  const filtered = rows.filter((row) => (!status || row.ledgerStatus === status) && (!partner || row.partnerId === partner)
    && (!q || `${row.name} ${row.city ?? ''} ${row.id} ${row.partner} ${row.commission?.invoiceNo ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const pages = Math.max(1, Math.ceil(filtered.length / SIZE));
  const shown = filtered.slice((Math.min(page, pages) - 1) * SIZE, Math.min(page, pages) * SIZE);

  const reverse = (row: LedgerRow, reason: string) => run(
    () => api.post<{ message: string }>(`/platform/marketing/commissions/${row.commission?.id}/reverse`, { reason }),
    (reply) => { ok(reply.message); setReversing(null); void reload(true); }
  );

  const exportRows = () => downloadCsv('ksf-payment-ledger', filtered.map((row) => ({
    pharmacy: row.name, reference: row.id, city: row.city ?? '', partner: row.partner, code: row.partnerCode ?? '', source: sourceLabel(row.source),
    registered: row.registeredAt.slice(0, 10), invoice: row.commission?.invoiceNo ?? '', verified: row.commission?.verifiedAt.slice(0, 10) ?? '',
    net_rs: row.commission ? (row.commission.net - row.commission.refunded) / 100 : '', rate: row.commission?.rate ?? '',
    commission_rs: row.commission ? row.commission.amount / 100 : '', release: row.commission?.releaseAt.slice(0, 10) ?? '', status: row.ledgerStatus
  })));

  return (
    <>
      <Crumbs trail={[{ label: 'Super admin', to: '/platform' }, { label: 'Finance' }, { label: 'Payment ledger' }]} separator="›" />
      <div className="page-head">
        <div>
          <h1>Payment ledger</h1>
          <p className="sub">Review first payments from referred pharmacies and the commission on each. Refunding a payment reverses its commission.</p>
        </div>
        <div className="actions"><Button variant="outline" icon={<Download size={16} />} onClick={exportRows} disabled={!filtered.length}>Export ledger</Button></div>
      </div>
      {data && (
        <div className="grid grid-3 mb-5 partner-cards">
          <StatCard label="Referred pharmacies" value={number(rows.length)} hint={`${number(rows.filter((row) => row.ledgerStatus === 'trial').length)} on trial`} />
          <StatCard label="First payments" value={rupees(data.totals.net)} tone="info" hint="Net of refunds" />
          <StatCard label="Commission" value={rupees(data.totals.commission)} tone="gold" hint="Not reversed" />
        </div>
      )}
      <div className="toolbar">
        <SearchField value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search pharmacy, partner or invoice…" />
        <SelectInput aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} placeholder="All statuses"
          options={['trial', 'expired', 'pending', 'available', 'reserved', 'paid', 'reversed'].map((value) => ({ value, label: { trial: 'Trial', expired: 'Expired', pending: 'On hold', available: 'Available', reserved: 'In a request', paid: 'Paid', reversed: 'Reversed' }[value] ?? value }))} />
        <SelectInput aria-label="Partner" value={partner} onChange={(e) => { setPartner(e.target.value); setPage(1); }} placeholder="All partners" options={partners.map(([value, label]) => ({ value, label }))} />
      </div>
      <div className="table-wrap">
        {loading && !data ? <TableSkeleton rows={8} columns={7} /> : !filtered.length ? (
          <EmptyState icon={<FileSpreadsheet size={28} />} title={rows.length ? 'Nothing matches' : 'No referred pharmacies yet'} />
        ) : (
          <>
            <div className="table-scroll">
              <table className="tbl responsive">
                <thead><tr><th>Pharmacy</th><th>Partner</th><th>Payment</th><th className="t-right">Net amount</th><th className="t-right">Commission</th><th>Release</th><th>Status</th><th className="t-right"><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.id}>
                      <td className="cell-title"><div className="cell-main">{row.name}</div><div className="cell-sub">{row.city ?? '—'} · {row.id} · {sourceLabel(row.source)}</div></td>
                      <td data-label="Partner">{row.partner}<div className="cell-sub mono">{row.partnerCode ?? ''}</div></td>
                      <td data-label="Payment">{row.commission ? <>{row.commission.invoiceNo ?? '—'}<div className="cell-sub">{date(row.commission.verifiedAt)} · {row.plan ?? ''}</div></> : <span className="t-dim">{row.status === 'trial' ? `Trial until ${date(row.trialEndsAt)}` : 'No payment'}</span>}</td>
                      <td data-label="Net amount" className="t-right">{row.commission ? rupees(row.commission.net - row.commission.refunded) : '—'}{row.commission?.refunded ? <div className="cell-sub">{rupees(row.commission.refunded)} refunded</div> : null}</td>
                      <td data-label="Commission" className="t-right">{row.commission ? <><span className="t-semi">{rupees(row.commission.amount)}</span><div className="cell-sub">{row.commission.rate}% · {row.commission.tier}</div></> : '—'}</td>
                      <td data-label="Release">{row.commission ? date(row.commission.releaseAt) : '—'}</td>
                      <td data-label="Status"><CommissionBadge status={row.ledgerStatus} />{row.commission?.reversalReason && <div className="cell-sub">{row.commission.reversalReason}</div>}</td>
                      <td data-label="Action" className="cell-actions">
                        {manage && row.commission && ['pending', 'available'].includes(row.ledgerStatus) && (
                          <div className="row-actions"><button className="icon-btn" title="Reverse commission" aria-label={`Reverse the commission on ${row.name}`} onClick={() => setReversing(row)}><Undo2 size={16} /></button></div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={Math.min(page, pages)} pages={pages} total={filtered.length} size={SIZE} onPage={setPage} />
          </>
        )}
      </div>
      <ConfirmDialog
        open={!!reversing} onCancel={() => setReversing(null)} loading={busy} requireReason reasonLabel="Reason (the partner sees it)"
        onConfirm={(reason) => { if (reversing) void reverse(reversing, reason); }}
        title="Reverse this commission?"
        message={<>{reversing ? rupees(reversing.commission?.amount ?? 0) : ''} for {reversing?.name} is taken off {reversing?.partner}’s balance. To refund the pharmacy, refund the payment under Income instead; that reverses the commission too.</>}
        confirmLabel="Reverse commission"
      />
    </>
  );
}
