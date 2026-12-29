/* ==========================================================================
   Platform › Risk reviews (2.12.0)
   --------------------------------------------------------------------------
   Holds on a partner's payouts while something is checked. KSF opens one on
   its own when a newly registered pharmacy shares a phone number with one
   already on KSF; the marketing desk can open one by hand. While a review
   is open the partner cannot withdraw and the finance desk cannot approve
   or pay. Clear it to release payouts, or close it by suspending the
   partner.
   ========================================================================== */

import { useState } from 'react';
import { ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useAction, useApiData } from '../../../hooks/useApi';
import { api, ApiError } from '../../../services/api';
import { Badge, Button, Card, ConfirmDialog, EmptyState, SelectInput, Tabs, TableSkeleton, TextInput } from '../../../components/ui';
import { date } from '../../../utils/format';
import type { AdminPartnerRow, ReviewRow } from '../../../types/partner';
import { Crumbs } from '../../subscription/wallet-ui';

const KIND: Record<ReviewRow['kind'], string> = { manual: 'Opened by KSF', duplicate: 'Duplicate pharmacy', 'self-referral': 'Self-referral' };

export default function Reviews() {
  const { can, ok } = useApp();
  const { busy, run } = useAction();
  const { data, loading, reload } = useApiData<{ data: ReviewRow[] }>('/platform/marketing/reviews');
  const partners = useApiData<{ data: AdminPartnerRow[] }>('/platform/marketing/partners');
  const [filter, setFilter] = useState<'open' | 'closed' | 'all'>('open');
  const [partnerId, setPartnerId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<Record<string, string>>({});
  const [opening, setOpening] = useState(false);
  const [closing, setClosing] = useState<{ row: ReviewRow; outcome: 'clear' | 'suspend' } | null>(null);
  const manage = can('platform.marketing.manage');
  const rows = (data?.data ?? []).filter((row) => filter === 'all' || (filter === 'open' ? row.status === 'open' : row.status !== 'open'));
  const openCount = (data?.data ?? []).filter((row) => row.status === 'open').length;

  const open = async () => {
    setOpening(true);
    setError({});
    try {
      const reply = await api.post<{ message: string }>('/platform/marketing/reviews', { partnerId, reason });
      ok(reply.message);
      setPartnerId('');
      setReason('');
      void reload(true);
    } catch (problem) {
      setError({ [problem instanceof ApiError && problem.field ? problem.field : 'reason']: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setOpening(false);
    }
  };

  const close = (row: ReviewRow, outcome: 'clear' | 'suspend', note: string) => run(
    () => api.post<{ message: string }>(`/platform/marketing/reviews/${row.id}/${outcome}`, { note }),
    (reply) => { ok(reply.message); setClosing(null); void reload(true); }
  );

  return (
    <>
      <Crumbs trail={[{ label: 'Super admin', to: '/platform' }, { label: 'Finance' }, { label: 'Risk reviews' }]} separator="›" />
      <div className="page-head">
        <div>
          <h1>Risk reviews</h1>
          <p className="sub">Investigate suspected duplicates and hold withdrawals.</p>
        </div>
      </div>
      {manage && (
        <Card icon={<ShieldAlert size={18} />} title="Place a temporary payment hold" subtitle="The partner is told their payouts are paused while KSF reviews their account." className="mb-5">
          <div className="review-form">
            <SelectInput label="Partner" value={partnerId} error={error.partnerId} onChange={(e) => setPartnerId(e.target.value)} placeholder="Choose a partner"
              options={(partners.data?.data ?? []).filter((row) => row.status === 'active' || row.status === 'suspended').map((row) => ({ value: row.id, label: `${row.name} · ${row.code ?? '—'}` }))} />
            <TextInput label="Reason" placeholder="Two registrations from the same shop" value={reason} error={error.reason} onChange={(e) => setReason(e.target.value)} />
            <Button variant="primary" loading={opening} disabled={!partnerId || reason.trim().length < 4} onClick={() => { void open(); }}>Open review</Button>
          </div>
        </Card>
      )}
      <Tabs value={filter} onChange={setFilter} tabs={[{ value: 'open', label: 'Open', count: openCount }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All', count: data?.data.length }]} />
      <div className="table-wrap">
        {loading && !data ? <TableSkeleton rows={5} columns={5} /> : !rows.length ? (
          <EmptyState icon={<ShieldCheck size={28} />} title={filter === 'open' ? 'No open reviews' : 'Nothing here'} message={filter === 'open' ? 'Every partner can withdraw. Suspected duplicates open a review on their own.' : undefined} />
        ) : (
          <div className="table-scroll">
            <table className="tbl responsive">
              <thead><tr><th>Case</th><th>Partner</th><th>Reason</th><th>Status</th><th className="t-right"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-title"><span className="cell-main mono">{row.reference}</span><div className="cell-sub">{date(row.opened_at)} · {row.opened_by_name}</div></td>
                    <td data-label="Partner">{row.partner}<div className="cell-sub mono">{row.partnerCode ?? ''}</div></td>
                    <td data-label="Reason"><Badge tone={row.kind === 'manual' ? 'neutral' : 'warn'} dot={false}>{KIND[row.kind]}</Badge><div className="t-sm mt-2">{row.reason}</div>{row.pharmacy && <div className="cell-sub">Pharmacy: {row.pharmacy}</div>}</td>
                    <td data-label="Status">
                      {row.status === 'open' ? <Badge tone="warn">Open</Badge> : row.status === 'cleared' ? <Badge tone="ok">Cleared</Badge> : <Badge tone="danger">Suspended</Badge>}
                      {row.closed_at && <div className="cell-sub">{date(row.closed_at)}{row.note ? ` · ${row.note}` : ''}</div>}
                    </td>
                    <td data-label="Action" className="cell-actions">
                      {manage && row.status === 'open' && (
                        <div className="row-actions">
                          <Button size="sm" variant="outline" icon={<ShieldCheck size={14} />} onClick={() => setClosing({ row, outcome: 'clear' })}>Clear</Button>
                          <Button size="sm" variant="danger" icon={<ShieldX size={14} />} onClick={() => setClosing({ row, outcome: 'suspend' })}>Suspend</Button>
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
      <ConfirmDialog
        open={!!closing} onCancel={() => setClosing(null)} loading={busy} tone={closing?.outcome === 'suspend' ? 'danger' : 'warn'}
        requireReason={closing?.outcome === 'suspend'} reasonLabel="What you found"
        onConfirm={(note) => { if (closing) void close(closing.row, closing.outcome, note); }}
        title={closing?.outcome === 'clear' ? `Clear ${closing.row.reference}?` : `Suspend ${closing?.row.partner ?? ''}?`}
        message={closing?.outcome === 'clear'
          ? 'Payouts open again for this partner, unless another review is open.'
          : 'The review closes and the partner is suspended: their code stops crediting new pharmacies and they cannot withdraw.'}
        confirmLabel={closing?.outcome === 'clear' ? 'Clear review' : 'Suspend partner'}
      />
    </>
  );
}
