/* ==========================================================================
   Partner › Payouts
   --------------------------------------------------------------------------
   Commission that is eligible now, the payment method (masked), and every
   transfer KSF has made, each with a statement: what it paid for, line by
   line, which prints. Export the history for a spreadsheet.
   ========================================================================== */

import { useState } from 'react';
import { Download, FileText, Landmark, Printer } from 'lucide-react';
import { useApiData } from '../../hooks/useApi';
import { Button, Card, EmptyState, Modal, TableSkeleton } from '../../components/ui';
import { PrintSheet, printSheet } from '../../components/print';
import { date, dateTime, downloadCsv, rupees } from '../../utils/format';
import type { PayoutsReply, StatementReply } from '../../types/partner';
import { PAYOUT_LABELS, PartnerHead, WithdrawalBadge } from './partner-ui';

export default function Payouts() {
  const { data, loading } = useApiData<PayoutsReply>('/partner/payouts');
  const [statement, setStatement] = useState<string | null>(null);
  const method = data?.methods[0];
  const eligibleTotal = (data?.eligible ?? []).reduce((total, row) => total + row.amount, 0);

  const exportRows = () => downloadCsv('ksf-payouts', (data?.transfers ?? []).map((row) => ({
    reference: row.reference, paid_on: row.paid_at?.slice(0, 10) ?? '', method: row.destination, amount_rs: row.amount_paisa / 100, transfer_reference: row.transfer_reference ?? ''
  })));

  return (
    <>
      <PartnerHead
        title="Payouts" sub="Eligible commission, your payment method and every transfer KSF has made to you."
        actions={(
          <>
            <Button variant="outline" icon={<Printer size={16} />} onClick={() => window.print()}>Print</Button>
            <Button variant="outline" icon={<Download size={16} />} onClick={exportRows} disabled={!data?.transfers.length}>Export</Button>
          </>
        )}
      />
      {loading && !data ? <div className="table-wrap"><TableSkeleton rows={4} columns={4} /></div> : data && (
        <>
          <div className="grid grid-2 mb-5 partner-pair">
            <Card title="Eligible commissions" subtitle={`${rupees(eligibleTotal)} past the hold and not yet requested`} pad={false}>
              {data.eligible.length ? (
                <div className="table-scroll">
                  <table className="tbl responsive">
                    <thead><tr><th>Pharmacy</th><th>Released</th><th className="t-right">Commission</th></tr></thead>
                    <tbody>
                      {data.eligible.map((row) => (
                        <tr key={row.id}>
                          <td className="cell-title"><div className="cell-main">{row.pharmacy}</div><div className="cell-sub">{row.plan ?? '—'} · {row.rate}%</div></td>
                          <td data-label="Released">{date(row.releasedAt)}</td>
                          <td data-label="Commission" className="t-right t-semi">{rupees(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="card-body"><p className="t-sm t-dim">Nothing is eligible right now. Commission becomes eligible after its hold.</p></div>}
            </Card>
            <Card icon={<Landmark size={18} />} title="Payment method">
              {method ? (
                <div className="payout-method">
                  <strong>{PAYOUT_LABELS[method.kind]}{method.bankName ? ` · ${method.bankName}` : ''}</strong>
                  <span className="mono">{method.destination}</span>
                  <span className="t-dim t-sm">{method.title}</span>
                </div>
              ) : <p className="t-sm t-dim">No payment method yet.</p>}
              <p className="t-xs t-dim mt-3">Contact KSF Finance to change your payout details.</p>
            </Card>
          </div>
          <Card title="Transfer history" subtitle="Withdrawals KSF has paid" pad={false}>
            {data.transfers.length ? (
              <div className="table-scroll">
                <table className="tbl responsive">
                  <thead><tr><th>Reference</th><th>Paid on</th><th>Method</th><th className="t-right">Amount</th><th>Status</th><th className="t-right"><span className="sr-only">Statement</span></th></tr></thead>
                  <tbody>
                    {data.transfers.map((row) => (
                      <tr key={row.id}>
                        <td className="cell-title"><span className="cell-main mono">{row.reference}</span><div className="cell-sub">Transfer {row.transfer_reference}</div></td>
                        <td data-label="Paid on">{date(row.paid_at)}</td>
                        <td data-label="Method" className="mono">{row.destination}</td>
                        <td data-label="Amount" className="t-right t-semi">{rupees(row.amount_paisa)}</td>
                        <td data-label="Status"><WithdrawalBadge status={row.status} /></td>
                        <td data-label="Statement" className="cell-actions"><div className="row-actions"><Button size="sm" variant="ghost" icon={<FileText size={14} />} onClick={() => setStatement(row.id)}>View statement</Button></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState icon={<Landmark size={28} />} title="No transfers yet" message="Request a withdrawal from your Wallet once commission is available." />}
          </Card>
        </>
      )}
      {statement && <Statement id={statement} onClose={() => setStatement(null)} />}
    </>
  );
}

function Statement({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, loading } = useApiData<StatementReply>(`/partner/withdrawals/${id}`, [id]);
  return (
    <Modal
      open onClose={onClose} size="lg" icon={<FileText />} title={data ? `Statement ${data.data.reference}` : 'Statement'}
      subtitle={data ? `${data.partner.name} · ${data.partner.code ?? ''}` : undefined}
      footer={<><Button variant="outline" onClick={onClose}>Close</Button><Button variant="primary" icon={<Printer size={16} />} onClick={printSheet} disabled={!data}>Print</Button></>}
    >
      {loading && !data ? <TableSkeleton rows={4} columns={3} /> : data && (
        <>
          <StatementBody data={data} />
          <PrintSheet title={`Payout statement ${data.data.reference}`} subtitle={`${data.partner.name} · ${data.partner.code ?? ''}`} issuer={<><strong>KSF Pharmacy</strong><span>Partner programme</span></>}>
            <StatementBody data={data} />
          </PrintSheet>
        </>
      )}
    </Modal>
  );
}

function StatementBody({ data }: { data: StatementReply }) {
  return (
    <div className="statement">
      <dl className="detail-list">
        <div className="detail-row"><dt>Requested</dt><dd>{dateTime(data.data.requested_at)}</dd></div>
        <div className="detail-row"><dt>Paid</dt><dd>{dateTime(data.data.paid_at)}</dd></div>
        <div className="detail-row"><dt>Sent to</dt><dd className="mono">{data.data.destination}</dd></div>
        <div className="detail-row"><dt>Transfer reference</dt><dd className="mono">{data.data.transfer_reference ?? '—'}</dd></div>
      </dl>
      <table className="tbl mt-4">
        <thead><tr><th>Item</th><th>Detail</th><th className="t-right">Amount</th></tr></thead>
        <tbody>
          {data.lines.map((line, index) => (
            <tr key={`${line.kind}-${index}`}><td>{line.label}</td><td className="t-dim t-sm">{line.detail}</td><td className={`t-right ${line.amount < 0 ? 't-danger' : ''}`}>{rupees(line.amount)}</td></tr>
          ))}
          <tr className="statement-total"><td colSpan={2}><strong>Total paid</strong></td><td className="t-right"><strong>{rupees(data.data.amount_paisa)}</strong></td></tr>
        </tbody>
      </table>
    </div>
  );
}
