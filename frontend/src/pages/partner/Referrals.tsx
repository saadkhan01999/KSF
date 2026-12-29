/* ==========================================================================
   Partner › My referrals
   --------------------------------------------------------------------------
   Every pharmacy that registered with the partner's code or link: when, from
   which channel and campaign, its plan, where its subscription stands and
   the commission on it. Filters by status, plan and source, a search, eight
   to a page, an export, and the full story of one pharmacy in a drawer.
   ========================================================================== */

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Eye, Store } from 'lucide-react';
import { useApiData } from '../../hooks/useApi';
import { Button, Drawer, EmptyState, Pager, SearchField, SelectInput, TableSkeleton } from '../../components/ui';
import { DetailRow } from '../../components/account-ui';
import { date, downloadCsv, number, rupees } from '../../utils/format';
import type { ReferralRow } from '../../types/partner';
import { CommissionBadge, PartnerHead, ReferralBadge, sourceLabel } from './partner-ui';

const SIZE = 8;

export default function Referrals() {
  const [params, setParams] = useSearchParams();
  const { data, loading } = useApiData<{ data: ReferralRow[]; sources: Record<string, string> }>('/partner/referrals');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<ReferralRow | null>(null);
  const status = params.get('status') ?? '';
  const plan = params.get('plan') ?? '';
  const source = params.get('source') ?? '';
  const q = params.get('q') ?? '';

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  };

  const rows = useMemo(() => data?.data ?? [], [data]);
  const plans = useMemo(() => [...new Set(rows.map((row) => row.plan).filter((value): value is string => !!value))], [rows]);
  const sources = useMemo(() => [...new Set(rows.map((row) => row.source))], [rows]);
  const filtered = rows.filter((row) => (!status || row.status === status) && (!plan || row.plan === plan) && (!source || row.source === source)
    && (!q || `${row.name} ${row.city ?? ''} ${row.id} ${row.campaign ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const pages = Math.max(1, Math.ceil(filtered.length / SIZE));
  const shown = filtered.slice((Math.min(page, pages) - 1) * SIZE, Math.min(page, pages) * SIZE);

  const exportRows = () => downloadCsv('ksf-my-referrals', filtered.map((row) => ({
    pharmacy: row.name, city: row.city ?? '', reference: row.id, registered: row.registeredAt.slice(0, 10), plan: row.plan ?? '',
    source: sourceLabel(row.source), campaign: row.campaign ?? '', status: row.status,
    first_payment_rs: row.commission ? (row.commission.net - row.commission.refunded) / 100 : '',
    commission_rs: row.commission && row.commission.status !== 'reversed' ? row.commission.amount / 100 : '', commission_status: row.commission?.status ?? ''
  })));

  return (
    <>
      <PartnerHead
        title="My referrals" sub="Every pharmacy that registered with your code, and where its subscription stands."
        actions={<Button variant="outline" icon={<Download size={16} />} onClick={exportRows} disabled={!filtered.length}>Export</Button>}
      />
      <div className="toolbar">
        <SearchField value={q} onChange={(value) => setFilter('q', value)} placeholder="Search pharmacy, city or RF-…" />
        <SelectInput aria-label="Status" value={status} onChange={(e) => setFilter('status', e.target.value)} placeholder="All statuses"
          options={[{ value: 'subscribed', label: 'Subscribed' }, { value: 'trial', label: 'Trial' }, { value: 'expired', label: 'Expired' }, { value: 'refunded', label: 'Refunded' }]} />
        <SelectInput aria-label="Plan" value={plan} onChange={(e) => setFilter('plan', e.target.value)} placeholder="All plans" options={plans.map((value) => ({ value, label: value }))} />
        <SelectInput aria-label="Source" value={source} onChange={(e) => setFilter('source', e.target.value)} placeholder="All sources" options={sources.map((value) => ({ value, label: sourceLabel(value) }))} />
      </div>
      <div className="table-wrap">
        {loading && !data ? <TableSkeleton rows={6} columns={6} /> : !filtered.length ? (
          <EmptyState icon={<Store size={28} />} title={rows.length ? 'No pharmacy matches these filters' : 'No referrals yet'}
            message={rows.length ? 'Clear a filter to see more.' : 'When a pharmacy registers with your link or code, it appears here straight away.'} />
        ) : (
          <>
            <div className="table-scroll">
              <table className="tbl responsive">
                <thead><tr><th>Pharmacy</th><th>Registered</th><th>Plan</th><th>Source</th><th>Subscription</th><th className="t-right">Commission</th><th className="t-right"><span className="sr-only">Details</span></th></tr></thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.id}>
                      <td className="cell-title"><div className="cell-main">{row.name}</div><div className="cell-sub">{row.city ?? '—'} · {row.id}</div></td>
                      <td data-label="Registered">{date(row.registeredAt)}</td>
                      <td data-label="Plan">{row.plan ?? '—'}</td>
                      <td data-label="Source">{sourceLabel(row.source)}{row.campaign && <div className="cell-sub">{row.campaign}</div>}</td>
                      <td data-label="Subscription"><ReferralBadge status={row.status} />{row.status === 'trial' && row.trialEndsAt && <div className="cell-sub">until {date(row.trialEndsAt)}</div>}</td>
                      <td data-label="Commission" className="t-right">
                        {row.commission ? <><span className="t-semi">{rupees(row.commission.amount)}</span><div className="cell-sub">{row.commission.rate}% · {row.commission.tier}</div></> : <span className="t-dim">—</span>}
                      </td>
                      <td data-label="Details" className="cell-actions"><div className="row-actions"><button className="icon-btn" aria-label={`Details of ${row.name}`} title="Details" onClick={() => setOpen(row)}><Eye size={16} /></button></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={Math.min(page, pages)} pages={pages} total={filtered.length} size={SIZE} onPage={setPage} />
          </>
        )}
      </div>
      <p className="t-xs t-dim mt-3">{number(filtered.length)} of {number(rows.length)} pharmacies.</p>

      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} subtitle={open ? `${open.city ?? '—'} · ${open.id}` : undefined}>
        {open && (
          <dl className="detail-list">
            <DetailRow label="Registered">{date(open.registeredAt)}</DetailRow>
            <DetailRow label="Source">{sourceLabel(open.source)}{open.campaign ? ` · ${open.campaign}` : ''}</DetailRow>
            <DetailRow label="Subscription"><ReferralBadge status={open.status} /></DetailRow>
            <DetailRow label="Plan">{open.plan ?? '—'}</DetailRow>
            {open.status === 'trial' && <DetailRow label="Trial ends">{date(open.trialEndsAt)}</DetailRow>}
            {open.commission ? (
              <>
                <DetailRow label="First payment">{rupees(open.commission.net)}{open.commission.refunded ? ` (${rupees(open.commission.refunded)} refunded)` : ''}</DetailRow>
                <DetailRow label="Verified">{date(open.commission.verifiedAt)}</DetailRow>
                <DetailRow label="Rate">{open.commission.rate}% · {open.commission.tier}</DetailRow>
                <DetailRow label="Commission">{rupees(open.commission.amount)}</DetailRow>
                <DetailRow label="Status"><CommissionBadge status={open.commission.reserved ? 'reserved' : open.commission.status} /></DetailRow>
                <DetailRow label={open.commission.status === 'pending' ? 'Releases on' : 'Released'}>{date(open.commission.releaseAt)}</DetailRow>
                {open.commission.paidAt && <DetailRow label="Paid">{date(open.commission.paidAt)}</DetailRow>}
                {open.commission.reversalReason && <DetailRow label="Reversed because">{open.commission.reversalReason}</DetailRow>}
                {open.commission.clawback > 0 && <DetailRow label="Refunded after payout">{rupees(open.commission.clawback)} is taken off your next withdrawal.</DetailRow>}
              </>
            ) : (
              <DetailRow label="Commission">{open.status === 'trial' ? 'Earned when its first subscription payment is verified.' : 'No paid subscription yet.'}</DetailRow>
            )}
          </dl>
        )}
      </Drawer>
    </>
  );
}
