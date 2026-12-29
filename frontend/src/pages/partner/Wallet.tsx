/* ==========================================================================
   Partner › Wallet
   --------------------------------------------------------------------------
   Available to request (bonuses included, refunds after payout taken off),
   pending on hold, reserved in an open request, and paid out. Withdrawing
   asks for the whole available balance, to the destination KSF Finance
   approved — one request at a time, and never while the account is under
   review or suspended. The server checks every one of those rules again.
   ========================================================================== */

import { useState } from 'react';
import { ArrowUpRight, Landmark, ShieldAlert, Wallet as WalletIcon } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useAction, useApiData } from '../../hooks/useApi';
import { api } from '../../services/api';
import { Button, Card, EmptyState, Modal, SelectInput, StatCard, TableSkeleton } from '../../components/ui';
import { StatusNote } from '../../components/account-ui';
import { date, rupees } from '../../utils/format';
import type { WalletReply } from '../../types/partner';
import { PAYOUT_LABELS, PartnerHead, WithdrawalBadge } from './partner-ui';

export default function Wallet() {
  const { ok } = useApp();
  const { busy, run } = useAction();
  const { data, loading, reload } = useApiData<WalletReply>('/partner/wallet');
  const [confirming, setConfirming] = useState(false);
  const approved = data?.methods.filter((method) => method.approved) ?? [];
  const [methodId, setMethodId] = useState('');
  const chosen = methodId || approved[0]?.id || '';

  const request = () => run(() => api.post<{ message: string }>('/partner/withdrawals', { methodId: chosen }), (reply) => {
    ok(reply.message);
    setConfirming(false);
    void reload(true);
  });

  return (
    <>
      <PartnerHead title="Wallet" sub="Your balance, and withdrawals to your approved payout destination." />
      {loading && !data ? <div className="table-wrap"><TableSkeleton rows={4} columns={4} /></div> : data && (
        <>
          <div className="grid grid-4 mb-5 partner-cards">
            <StatCard label="Available to request" value={rupees(data.money.available)} icon={<WalletIcon size={20} />} hint={data.money.bonuses ? 'Includes earned bonuses' : 'Commission past its hold'} />
            <StatCard label="Pending" value={rupees(data.money.pending)} tone="warn" hint="Commission on hold" />
            <StatCard label="Reserved" value={rupees(data.money.reserved)} tone="gold" hint="In an open request" />
            <StatCard label="Paid out" value={rupees(data.money.paid)} tone="info" hint="Transferred to you" />
          </div>

          {data.review && (
            <StatusNote tone="warn" icon={<ShieldAlert size={17} />} title="Withdrawals paused pending account review">
              KSF is checking something on your account ({data.review.reference}). Your commission keeps counting; you can withdraw once the review is cleared.
            </StatusNote>
          )}
          {data.money.owed > 0 && (
            <StatusNote tone="warn" title={`${rupees(data.money.owed)} to recover`}>
              A pharmacy was refunded after its commission was paid to you. This comes off your next withdrawal.
            </StatusNote>
          )}

          <div className="grid grid-2 mb-5 partner-pair">
            <Card icon={<ArrowUpRight size={18} />} title="Withdraw available balance" subtitle="One full-balance request at a time.">
              <div className="col" style={{ gap: 14 }}>
                <div className="wallet-big"><span>Available now</span><strong>{rupees(data.money.available)}</strong></div>
                {approved.length > 1 && (
                  <SelectInput label="Send to" value={chosen} onChange={(e) => setMethodId(e.target.value)} options={approved.map((method) => ({ value: method.id, label: `${PAYOUT_LABELS[method.kind]} · ${method.destination}` }))} />
                )}
                {approved.length === 1 && <p className="t-sm">To <strong>{PAYOUT_LABELS[approved[0].kind]} · {approved[0].destination}</strong> ({approved[0].title})</p>}
                {data.blocked && <p className="t-sm t-dim">{data.blocked}</p>}
                <Button variant="primary" icon={<Landmark size={16} />} disabled={!data.canRequest || !chosen} onClick={() => setConfirming(true)}>Request withdrawal</Button>
              </div>
            </Card>
            <Card icon={<Landmark size={18} />} title="Payout destination" subtitle="Approved by KSF Finance">
              {data.methods.length ? (
                <ul className="partner-list">
                  {data.methods.map((method) => (
                    <li key={method.id}>
                      <span><strong>{PAYOUT_LABELS[method.kind]}</strong><span className="t-dim">{method.title}</span></span>
                      <span className="t-right"><strong className="mono">{method.destination}</strong><span className={method.approved ? 't-brand' : 't-dim'}>{method.approved ? 'Approved' : 'Waiting for approval'}</span></span>
                    </li>
                  ))}
                </ul>
              ) : <p className="t-sm t-dim">No payout destination yet.</p>}
              <p className="t-xs t-dim mt-3">Contact KSF Finance to change your payout details.</p>
            </Card>
          </div>

          <Card title="Withdrawal requests" subtitle="Requested, approved, paid or rejected" pad={false}>
            {data.withdrawals.length ? (
              <div className="table-scroll">
                <table className="tbl responsive">
                  <thead><tr><th>Reference</th><th>Date</th><th>Destination</th><th className="t-right">Amount</th><th>Status</th><th>Note</th></tr></thead>
                  <tbody>
                    {data.withdrawals.map((row) => (
                      <tr key={row.id}>
                        <td className="cell-title"><span className="cell-main mono">{row.reference}</span><div className="cell-sub">{row.items} item{row.items === 1 ? '' : 's'}</div></td>
                        <td data-label="Date">{date(row.requested_at)}</td>
                        <td data-label="Destination" className="mono">{row.destination}</td>
                        <td data-label="Amount" className="t-right t-semi">{rupees(row.amount_paisa)}</td>
                        <td data-label="Status"><WithdrawalBadge status={row.status} /></td>
                        <td data-label="Note" className="t-sm">{row.status === 'paid' ? `Ref ${row.transfer_reference}` : row.note ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState icon={<WalletIcon size={28} />} title="No withdrawals yet" />}
          </Card>
        </>
      )}
      <Modal
        open={confirming} onClose={() => setConfirming(false)} size="sm" icon={<Landmark />} title="Request this withdrawal?"
        subtitle="KSF Finance checks it, approves it and records the transfer reference."
        footer={<><Button variant="outline" onClick={() => setConfirming(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => { void request(); }}>Request {data ? rupees(data.money.available) : ''}</Button></>}
      >
        <p className="t-sm">Your whole available balance, <strong>{data ? rupees(data.money.available) : ''}</strong>, is reserved for this request until it is paid or rejected.</p>
      </Modal>
    </>
  );
}
