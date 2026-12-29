/* ==========================================================================
   Platform › Withdrawals (2.12.0)
   --------------------------------------------------------------------------
   Partners' requests for their available balance. The finance desk approves
   a request, sends the money outside KSF, then records the transfer
   reference, which marks it Paid and settles every commission and bonus in
   it. A request can be rejected with a reason, which frees the balance. A
   partner under risk review cannot be approved or paid until it is cleared.
   ========================================================================== */

import { useState } from 'react';
import { Check, Download, Landmark, Wallet, X } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useAction, useApiData } from '../../../hooks/useApi';
import { api, ApiError } from '../../../services/api';
import { Button, ConfirmDialog, EmptyState, Modal, Tabs, TableSkeleton, TextInput } from '../../../components/ui';
import { date, dateTime, downloadCsv, number, rupees } from '../../../utils/format';
import type { WithdrawalRow, WithdrawalStatus } from '../../../types/partner';
import { Crumbs } from '../../subscription/wallet-ui';
import { PAYOUT_LABELS, WithdrawalBadge } from '../../partner/partner-ui';

type Filter = 'open' | WithdrawalStatus | 'all';

export default function Withdrawals() {
  const { can, ok } = useApp();
  const { busy, run } = useAction();
  const { data, loading, reload } = useApiData<{ data: WithdrawalRow[]; seesAccounts: boolean }>('/platform/marketing/withdrawals');
  const [filter, setFilter] = useState<Filter>('open');
  const [approving, setApproving] = useState<WithdrawalRow | null>(null);
  const [rejecting, setRejecting] = useState<WithdrawalRow | null>(null);
  const [paying, setPaying] = useState<WithdrawalRow | null>(null);
  const money = can('platform.finance.manage');
  const rows = (data?.data ?? []).filter((row) => filter === 'all' || (filter === 'open' ? row.status === 'requested' || row.status === 'approved' : row.status === filter));
  const count = (status: WithdrawalStatus) => (data?.data ?? []).filter((row) => row.status === status).length;

  const act = (row: WithdrawalRow, action: 'approve' | 'reject', reason?: string) => run(
    () => api.post<{ message: string }>(`/platform/marketing/withdrawals/${row.id}/${action}`, reason ? { reason } : {}),
    (reply) => { ok(reply.message); setApproving(null); setRejecting(null); void reload(true); }
  );

  const exportRows = () => downloadCsv('ksf-partner-withdrawals', rows.map((row) => ({
    reference: row.reference, partner: row.partner ?? '', code: row.partnerCode ?? '', requested: row.requested_at.slice(0, 10), destination: row.destination,
    amount_rs: row.amount_paisa / 100, status: row.status, transfer_reference: row.transfer_reference ?? '', note: row.note ?? ''
  })));

  return (
    <>
      <Crumbs trail={[{ label: 'Super admin', to: '/platform' }, { label: 'Finance' }, { label: 'Withdrawals' }]} separator="›" />
      <div className="page-head">
        <div>
          <h1>Withdrawals</h1>
          <p className="sub">Review requests before recording the transfer reference.</p>
        </div>
        <div className="actions"><Button variant="outline" icon={<Download size={16} />} onClick={exportRows} disabled={!rows.length}>Export</Button></div>
      </div>
      <Tabs<Filter>
        value={filter} onChange={setFilter}
        tabs={[
          { value: 'open', label: 'To review', count: count('requested') + count('approved') }, { value: 'requested', label: 'Requested', count: count('requested') },
          { value: 'approved', label: 'Approved', count: count('approved') }, { value: 'paid', label: 'Paid', count: count('paid') },
          { value: 'rejected', label: 'Rejected', count: count('rejected') }, { value: 'all', label: 'All', count: data?.data.length }
        ]}
      />
      <div className="table-wrap">
        {loading && !data ? <TableSkeleton rows={6} columns={6} /> : !rows.length ? (
          <EmptyState icon={<Wallet size={28} />} title={filter === 'open' ? 'Nothing to review' : 'No withdrawals here'} message={filter === 'open' ? 'New requests from partners appear here.' : undefined} />
        ) : (
          <div className="table-scroll">
            <table className="tbl responsive">
              <thead><tr><th>Reference</th><th>Partner</th><th>Destination</th><th className="t-right">Amount</th><th>Status</th><th>Note</th><th className="t-right"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-title"><span className="cell-main mono">{row.reference}</span><div className="cell-sub">{date(row.requested_at)} · {number(row.items)} item{row.items === 1 ? '' : 's'}</div></td>
                    <td data-label="Partner">{row.partner}<div className="cell-sub mono">{row.partnerCode ?? ''}</div></td>
                    <td data-label="Destination">
                      <span className="mono">{row.account ? row.account.account : row.destination}</span>
                      {row.account && <div className="cell-sub">{PAYOUT_LABELS[row.account.kind] ?? row.account.kind}{row.account.bankName ? ` · ${row.account.bankName}` : ''} · {row.account.title}</div>}
                    </td>
                    <td data-label="Amount" className="t-right t-semi">{rupees(row.amount_paisa)}{row.clawback_paisa > 0 && <div className="cell-sub">after {rupees(row.clawback_paisa)} recovered</div>}</td>
                    <td data-label="Status"><WithdrawalBadge status={row.status} />{row.heldBy && (row.status === 'requested' || row.status === 'approved') && <div className="cell-sub t-danger">On hold: {row.heldBy}</div>}</td>
                    <td data-label="Note" className="t-sm">{row.status === 'paid' ? <>Ref <span className="mono">{row.transfer_reference}</span><div className="cell-sub">{dateTime(row.paid_at)}</div></> : row.note ?? '—'}</td>
                    <td data-label="Action" className="cell-actions">
                      {money && (
                        <div className="row-actions">
                          {row.status === 'requested' && <Button size="sm" variant="primary" icon={<Check size={14} />} disabled={!!row.heldBy} onClick={() => setApproving(row)}>Approve</Button>}
                          {row.status === 'approved' && <Button size="sm" variant="primary" icon={<Landmark size={14} />} disabled={!!row.heldBy} onClick={() => setPaying(row)}>Record transfer</Button>}
                          {(row.status === 'requested' || row.status === 'approved') && <button className="icon-btn" title="Reject" aria-label={`Reject ${row.reference}`} onClick={() => setRejecting(row)}><X size={16} /></button>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {!money && <p className="t-xs t-dim mt-3">Approving and paying withdrawals is for the finance desk.</p>}

      <ConfirmDialog
        open={!!approving} onCancel={() => setApproving(null)} loading={busy} tone="warn" confirmLabel="Approve"
        onConfirm={() => { if (approving) void act(approving, 'approve'); }}
        title={`Approve ${approving?.reference ?? ''}?`}
        message={<>{approving ? rupees(approving.amount_paisa) : ''} to {approving?.partner}. Send the money, then record its transfer reference.</>}
      />
      <ConfirmDialog
        open={!!rejecting} onCancel={() => setRejecting(null)} loading={busy} requireReason reasonLabel="Reason for rejection" confirmLabel="Reject request"
        onConfirm={(reason) => { if (rejecting) void act(rejecting, 'reject', reason); }}
        title={`Reject ${rejecting?.reference ?? ''}?`} message="The balance goes back to the partner, who is told your reason."
      />
      {paying && <PayDialog row={paying} onClose={() => setPaying(null)} onDone={(message) => { ok(message); setPaying(null); void reload(true); }} />}
    </>
  );
}

function PayDialog({ row, onClose, onDone }: { row: WithdrawalRow; onClose: () => void; onDone: (message: string) => void }) {
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pay = async () => {
    setBusy(true);
    setError('');
    try {
      const reply = await api.post<{ message: string }>(`/platform/marketing/withdrawals/${row.id}/pay`, { transferReference: reference });
      onDone(reply.message);
    } catch (problem) {
      setError(problem instanceof ApiError || problem instanceof Error ? problem.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" icon={<Landmark />} title={`Record the transfer for ${row.reference}`}
      subtitle={`${rupees(row.amount_paisa)} to ${row.partner} · ${row.account ? row.account.account : row.destination}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={reference.trim().length < 4} onClick={() => { void pay(); }}>Mark as paid</Button></>}>
      <TextInput label="Transfer reference" required autoFocus placeholder="IBFT-20261229-4471" value={reference} error={error} onChange={(e) => setReference(e.target.value)}
        hint="The bank’s or wallet’s reference for the transfer. Each one can be recorded once." />
    </Modal>
  );
}
