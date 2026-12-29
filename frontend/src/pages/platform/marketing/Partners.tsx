/* ==========================================================================
   Platform › Partners (2.12.0)
   --------------------------------------------------------------------------
   Every marketing partner and applicant: territory, referral code, this
   month against target, the rate their next conversion earns, and status.
   Approve an applicant (their code is issued then), reject one with a
   reason they will read, add a partner directly with a temporary password,
   edit, suspend, and reactivate once their withdrawals and reviews are
   settled. One partner opens in a drawer: their money, pharmacies,
   withdrawals, reviews and history, and for the finance desk the full
   payout account and the form to change it.
   ========================================================================== */

import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Ban, Check, Eye, KeyRound, Landmark, Pencil, RefreshCw, RotateCcw, UserPlus, UsersRound, X } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useAction, useApiData } from '../../../hooks/useApi';
import { api, ApiError } from '../../../services/api';
import {
  Button, ConfirmDialog, Drawer, EmptyState, Modal, SearchField, SelectInput, TableSkeleton, Tabs, TextInput
} from '../../../components/ui';
import { DetailRow } from '../../../components/account-ui';
import { ago, date, number, rupees, toPaisa, toRupeeInput } from '../../../utils/format';
import type { AdminPartnerDetail, AdminPartnerRow, PartnerStatus, PolicyView } from '../../../types/partner';
import { Crumbs } from '../../subscription/wallet-ui';
import { CommissionBadge, PAYOUT_LABELS, PartnerStatusBadge, ReferralBadge, WithdrawalBadge, sourceLabel } from '../../partner/partner-ui';

type Filter = 'all' | PartnerStatus;

export default function Partners() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { can, ok } = useApp();
  const { busy, run } = useAction();
  const { data, loading, reload } = useApiData<{ data: AdminPartnerRow[]; policy: PolicyView }>('/platform/marketing/partners');
  const [q, setQ] = useState('');
  const [form, setForm] = useState<AdminPartnerRow | 'new' | null>(null);
  const [approving, setApproving] = useState<AdminPartnerRow | null>(null);
  const [deciding, setDeciding] = useState<{ partner: AdminPartnerRow; action: 'reject' | 'suspend' | 'reactivate' } | null>(null);
  const manage = can('platform.marketing.manage');
  const filter = (params.get('status') as Filter) || 'all';

  const rows = useMemo(() => (data?.data ?? []).filter((row) => (filter === 'all' || row.status === filter)
    && (!q || `${row.name} ${row.email} ${row.code ?? ''} ${row.territory ?? ''} ${row.city ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [data, filter, q]);
  const count = (status: PartnerStatus) => (data?.data ?? []).filter((row) => row.status === status).length;
  const refresh = () => { void reload(true); };

  const decide = (partner: AdminPartnerRow, action: 'reject' | 'suspend' | 'reactivate', reason: string) => run(
    () => api.post<{ message: string }>(`/platform/marketing/partners/${partner.id}/${action}`, { reason }),
    (reply) => { ok(reply.message); setDeciding(null); refresh(); }
  );

  return (
    <>
      <Crumbs trail={[{ label: 'Super admin', to: '/platform' }, { label: 'Marketing', to: '/platform/marketing' }, { label: 'Partners' }]} separator="›" />
      <div className="page-head">
        <div>
          <h1>Partners</h1>
          <p className="sub">Manage referral codes, account status, territories and targets.</p>
        </div>
        <div className="actions">
          {manage && <Button variant="primary" icon={<UserPlus size={16} />} onClick={() => setForm('new')}>Add partner</Button>}
        </div>
      </div>
      <Tabs<Filter>
        value={filter}
        onChange={(value) => { const next = new URLSearchParams(params); if (value === 'all') next.delete('status'); else next.set('status', value); setParams(next, { replace: true }); }}
        tabs={[
          { value: 'all', label: 'All', count: data?.data.length }, { value: 'pending', label: 'Awaiting approval', count: count('pending') },
          { value: 'active', label: 'Active', count: count('active') }, { value: 'suspended', label: 'Suspended', count: count('suspended') },
          { value: 'profile', label: 'Profile incomplete', count: count('profile') }, { value: 'rejected', label: 'Not approved', count: count('rejected') }
        ]}
      />
      <div className="toolbar"><SearchField value={q} onChange={setQ} placeholder="Search name, e-mail, code or territory…" /></div>
      <div className="table-wrap">
        {loading && !data ? <TableSkeleton rows={6} columns={7} /> : !rows.length ? (
          <EmptyState icon={<UsersRound size={28} />} title={data?.data.length ? 'No partner matches' : 'No partners yet'}
            message={data?.data.length ? undefined : 'Marketers who register appear here for approval. You can also add a partner yourself.'} />
        ) : (
          <div className="table-scroll">
            <table className="tbl responsive partners-table">
              <thead><tr><th>Partner</th><th>Territory</th><th>Code</th><th className="t-right">Target</th><th className="t-right"><abbr title="The rate on the partner’s next paid conversion this month">Rate</abbr></th><th className="t-right">Signups</th><th>Status</th><th className="t-right"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-title"><button type="button" className="link-button cell-main" onClick={() => navigate(`/platform/marketing/partners/${row.id}`)}>{row.name}</button><div className="cell-sub">{row.email}</div></td>
                    <td data-label="Territory" className="cell-territory">{row.territory ?? '—'}{row.city && <div className="cell-sub">{row.city}</div>}</td>
                    <td data-label="Code" className="mono cell-nowrap">{row.code ?? '—'}</td>
                    <td data-label="Target" className="t-right cell-nowrap">{row.status === 'active' ? `${number(row.conversions)} / ${number(row.monthlyTarget)}` : number(row.monthlyTarget)}</td>
                    <td data-label="Next rate" className="t-right">{row.nextRate}%{row.rateOverride > 0 && <div className="cell-sub">Own rate</div>}</td>
                    <td data-label="Signups" className="t-right">{number(row.signups)}</td>
                    <td data-label="Status"><PartnerStatusBadge status={row.status} />{row.openReviews > 0 && <div className="cell-sub t-danger">Payouts on hold</div>}</td>
                    <td data-label="Actions" className="cell-actions">
                      <div className="row-actions">
                        <button className="icon-btn" title="Open" aria-label={`Open ${row.name}`} onClick={() => navigate(`/platform/marketing/partners/${row.id}`)}><Eye size={16} /></button>
                        {manage && row.status !== 'profile' && <button className="icon-btn" title="Edit" aria-label={`Edit ${row.name}`} onClick={() => setForm(row)}><Pencil size={16} /></button>}
                        {manage && row.status === 'pending' && <Button size="sm" variant="primary" icon={<Check size={14} />} onClick={() => setApproving(row)}>Approve</Button>}
                        {manage && (row.status === 'pending' || row.status === 'profile') && <button className="icon-btn" title="Reject" aria-label={`Reject ${row.name}`} onClick={() => setDeciding({ partner: row, action: 'reject' })}><X size={16} /></button>}
                        {manage && row.status === 'active' && <button className="icon-btn" title="Suspend" aria-label={`Suspend ${row.name}`} onClick={() => setDeciding({ partner: row, action: 'suspend' })}><Ban size={16} /></button>}
                        {manage && row.status === 'suspended' && (
                          <Button size="sm" variant="outline" icon={<RotateCcw size={14} />} disabled={row.openWithdrawals + row.openReviews > 0}
                            title={row.openWithdrawals + row.openReviews > 0 ? 'Resolve open withdrawals and reviews first' : undefined}
                            onClick={() => setDeciding({ partner: row, action: 'reactivate' })}>Reactivate</Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {form && <PartnerForm partner={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={(message) => { ok(message); setForm(null); refresh(); }} />}
      {approving && <ApproveDialog partner={approving} onClose={() => setApproving(null)} onDone={(message) => { ok(message); setApproving(null); refresh(); }} />}
      <ConfirmDialog
        open={!!deciding && deciding.action !== 'reactivate'} onCancel={() => setDeciding(null)} loading={busy}
        onConfirm={(reason) => { if (deciding) void decide(deciding.partner, deciding.action, reason); }}
        title={deciding?.action === 'reject' ? `Reject ${deciding.partner.name}?` : `Suspend ${deciding?.partner.name ?? ''}?`}
        message={deciding?.action === 'reject'
          ? 'They are told by e-mail, with your reason, and can correct their profile and apply again.'
          : 'Their code stops crediting new pharmacies and they cannot request withdrawals. Earned commission stays theirs.'}
        confirmLabel={deciding?.action === 'reject' ? 'Reject application' : 'Suspend partner'}
        requireReason reasonLabel={deciding?.action === 'reject' ? 'Reason (the applicant reads this)' : 'Reason for the suspension'}
      />
      <ConfirmDialog
        open={deciding?.action === 'reactivate'} onCancel={() => setDeciding(null)} loading={busy} tone="warn"
        onConfirm={() => { if (deciding) void decide(deciding.partner, 'reactivate', ''); }}
        title={`Reactivate ${deciding?.partner.name ?? ''}?`} message="Their code works again and they can request withdrawals." confirmLabel="Reactivate"
      />
      {id && <PartnerDrawer id={id} onClose={() => navigate('/platform/marketing/partners')} onEdit={(row) => setForm(row)} onChanged={refresh} />}
    </>
  );
}

/* ------------------------------------------------------------- the form */

/** Fourteen characters with every kind the password rules ask for, from the browser's secure random source. */
const tempPassword = (): string => {
  const random = (below: number) => crypto.getRandomValues(new Uint32Array(1))[0] % below;
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?'];
  const all = sets.join('');
  const chars = [...sets.map((set) => set[random(set.length)]), ...Array.from({ length: 10 }, () => all[random(all.length)])];
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const other = random(index + 1);
    [chars[index], chars[other]] = [chars[other], chars[index]];
  }
  return chars.join('');
};

function PartnerForm({ partner, onClose, onSaved }: { partner: AdminPartnerRow | null; onClose: () => void; onSaved: (message: string) => void }) {
  const [form, setForm] = useState({
    name: partner?.name ?? '', email: partner?.email ?? '', phone: partner?.phone ?? '', city: partner?.city ?? '', territory: partner?.territory ?? '',
    code: partner?.code ?? '', monthlyTarget: String(partner?.monthlyTarget ?? 10), rateOverride: String(partner?.rateOverride ?? 0),
    spend: toRupeeInput(partner?.marketingSpend ?? 0) || '0', password: partner ? '' : tempPassword()
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));

  const save = async () => {
    setBusy(true);
    setErrors({});
    const body = {
      name: form.name, territory: form.territory, phone: form.phone, city: form.city, code: form.code || undefined,
      monthlyTarget: Number(form.monthlyTarget), rateOverride: Number(form.rateOverride), marketingSpendPaisa: toPaisa(form.spend),
      ...(partner ? {} : { email: form.email, password: form.password })
    };
    try {
      const reply = partner
        ? await api.patch<{ message: string }>(`/platform/marketing/partners/${partner.id}`, body)
        : await api.post<{ message: string }>('/platform/marketing/partners', body);
      onSaved(reply.message);
    } catch (problem) {
      const field = problem instanceof ApiError && problem.field ? ({ marketingSpendPaisa: 'spend' } as Record<string, string>)[problem.field] ?? problem.field : 'name';
      setErrors({ [field]: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} size="lg" icon={partner ? <Pencil /> : <UserPlus />} title={partner ? `Edit ${partner.name}` : 'Add partner'}
      subtitle={partner ? 'Changes apply from now on. Pharmacies already credited stay with them.' : 'The partner signs in with this e-mail and the temporary password, then chooses their own.'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => { void save(); }}>{partner ? 'Save partner' : 'Add partner'}</Button></>}
    >
      <div className="col" style={{ gap: 14 }}>
        <div className="grid-2">
          <TextInput label="Name" required autoFocus value={form.name} error={errors.name} onChange={set('name')} />
          <TextInput label="Territory" required placeholder="Lahore — Gulberg" value={form.territory} error={errors.territory} onChange={set('territory')} />
        </div>
        <div className="grid-2">
          <TextInput label="E-mail" type="email" required={!partner} disabled={!!partner} value={form.email} error={errors.email} onChange={set('email')} hint={partner ? 'Changed by the partner from their account.' : undefined} />
          <TextInput label="Mobile" inputMode="tel" placeholder="0300 1234567" value={form.phone} error={errors.phone} onChange={set('phone')} />
        </div>
        <div className="grid-2">
          <TextInput label="City" value={form.city} error={errors.city} onChange={set('city')} />
          <TextInput label="Referral code" placeholder="Made from the name if empty" value={form.code} error={errors.code} onChange={(e) => setForm((current) => ({ ...current, code: e.target.value.toUpperCase() }))} hint="Letters, digits and dashes, unique across pharmacies and partners." />
        </div>
        <div className="grid-3">
          <TextInput label="Monthly target" inputMode="numeric" suffix="paid" value={form.monthlyTarget} error={errors.monthlyTarget} onChange={set('monthlyTarget')} />
          <TextInput label="Rate" inputMode="decimal" suffix="%" hint="0 uses the tiers" value={form.rateOverride} error={errors.rateOverride} onChange={set('rateOverride')} />
          <TextInput label="Marketing spend" inputMode="decimal" prefix="Rs" hint="Counted in their acquisition cost" value={form.spend} error={errors.spend} onChange={set('spend')} />
        </div>
        {!partner && (
          <TextInput
            label="Temporary password" required value={form.password} error={errors.password} onChange={set('password')}
            hint="Give it to the partner in person or by phone. It is not e-mailed."
            icon={<KeyRound size={16} />}
          />
        )}
        {!partner && <div><Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} onClick={() => setForm((current) => ({ ...current, password: tempPassword() }))}>New temporary password</Button></div>}
      </div>
    </Modal>
  );
}

function ApproveDialog({ partner, onClose, onDone }: { partner: AdminPartnerRow; onClose: () => void; onDone: (message: string) => void }) {
  const [code, setCode] = useState(partner.code ?? '');
  const [target, setTarget] = useState(String(partner.monthlyTarget || 10));
  const [rate, setRate] = useState(String(partner.rateOverride || 0));
  const [error, setError] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const method = partner.payoutMethods[0];

  const approve = async () => {
    setBusy(true);
    setError({});
    try {
      const reply = await api.post<{ message: string }>(`/platform/marketing/partners/${partner.id}/approve`, { code: code || undefined, monthlyTarget: Number(target), rateOverride: Number(rate) });
      onDone(reply.message);
    } catch (problem) {
      setError({ [problem instanceof ApiError && problem.field ? problem.field : 'code']: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} size="md" icon={<Check />} title={`Approve ${partner.name}`}
      subtitle="Their referral code works from now on, and their payout destination is approved with them."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => { void approve(); }}>Approve partner</Button></>}
    >
      <div className="col" style={{ gap: 14 }}>
        <dl className="detail-list">
          <DetailRow label="Territory">{partner.territory ?? '—'}</DetailRow>
          <DetailRow label="City · mobile">{partner.city ?? '—'} · {partner.phone ?? '—'}</DetailRow>
          <DetailRow label="CNIC">{partner.cnic ?? '—'}</DetailRow>
          <DetailRow label="Experience">{partner.experience ?? '—'}</DetailRow>
          <DetailRow label="Paid to">{method ? `${PAYOUT_LABELS[method.kind]} · ${method.destination} · ${method.title}` : '—'}</DetailRow>
          <DetailRow label="Training">{partner.training.done} of {partner.training.total} answered correctly</DetailRow>
        </dl>
        <TextInput label="Referral code" placeholder="Made from the name if empty" value={code} error={error.code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <div className="grid-2">
          <TextInput label="Monthly target" inputMode="numeric" value={target} error={error.monthlyTarget} onChange={(e) => setTarget(e.target.value)} />
          <TextInput label="Rate" inputMode="decimal" suffix="%" hint="0 uses the tiers" value={rate} error={error.rateOverride} onChange={(e) => setRate(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

/* ----------------------------------------------------------- the drawer */

function PartnerDrawer({ id, onClose, onEdit, onChanged }: { id: string; onClose: () => void; onEdit: (row: AdminPartnerRow) => void; onChanged: () => void }) {
  const { can, ok } = useApp();
  const { data, loading, reload } = useApiData<AdminPartnerDetail>(`/platform/marketing/partners/${id}`, [id]);
  const [payout, setPayout] = useState(false);
  const partner = data?.data;

  return (
    <Drawer open onClose={onClose} title={partner?.name ?? 'Partner'} subtitle={partner ? `${partner.code ?? 'No code yet'} · ${partner.territory ?? '—'}` : undefined}
      footer={partner && can('platform.marketing.manage') && partner.status !== 'profile'
        ? <Button variant="outline" icon={<Pencil size={15} />} onClick={() => onEdit({ ...partner, conversions: 0, nextRate: 0, signups: 0, openWithdrawals: 0, openReviews: 0, lastLoginAt: null })}>Edit</Button>
        : undefined}>
      {loading && !data ? <TableSkeleton rows={6} columns={2} /> : data && partner && (
        <div className="col" style={{ gap: 20 }}>
          <div className="row-tight" style={{ flexWrap: 'wrap' }}><PartnerStatusBadge status={partner.status} />{partner.statusReason && <span className="t-sm t-dim">{partner.statusReason}</span>}</div>
          <div className="drawer-money">
            <div><span>Total</span><strong>{rupees(data.money.total)}</strong></div>
            <div><span>On hold</span><strong>{rupees(data.money.pending)}</strong></div>
            <div><span>Available</span><strong>{rupees(data.money.available)}</strong></div>
            <div><span>Paid</span><strong>{rupees(data.money.paid)}</strong></div>
          </div>
          <dl className="detail-list">
            <DetailRow label="E-mail">{partner.email}</DetailRow>
            <DetailRow label="Mobile">{partner.phone ?? '—'}</DetailRow>
            <DetailRow label="City">{partner.city ?? '—'}</DetailRow>
            <DetailRow label="CNIC">{partner.cnic ?? '—'}</DetailRow>
            <DetailRow label="Target · rate">{partner.monthlyTarget} a month · {partner.rateOverride > 0 ? `${partner.rateOverride}% own rate` : 'tiers'}</DetailRow>
            <DetailRow label="Marketing spend">{rupees(partner.marketingSpend)}</DetailRow>
            <DetailRow label="Applied · approved">{date(partner.submittedAt)} · {date(partner.approvedAt)}</DetailRow>
            <DetailRow label="Training">{partner.training.done} of {partner.training.total}</DetailRow>
            <DetailRow label="Payout destination">
              {partner.payoutMethods.length ? partner.payoutMethods.map((method) => (
                <span key={method.id} className="d-block">
                  {PAYOUT_LABELS[method.kind]}{method.bankName ? ` · ${method.bankName}` : ''} · <span className="mono">{data.seesAccounts && method.account ? method.account : method.destination}</span> · {method.title}
                  {!method.approved && <em className="t-dim"> (not approved yet)</em>}
                </span>
              )) : '—'}
              {can('platform.finance.manage') && <div className="mt-2"><Button size="sm" variant="outline" icon={<Landmark size={14} />} onClick={() => setPayout(true)}>Change payout destination</Button></div>}
            </DetailRow>
          </dl>

          <section>
            <h4 className="drawer-h">Pharmacies ({data.referrals.length})</h4>
            {data.referrals.length ? (
              <ul className="drawer-list">
                {data.referrals.slice(0, 30).map((row) => (
                  <li key={row.id}>
                    <span className="grow"><strong>{row.name}</strong><span className="t-xs t-dim">{row.city ?? '—'} · {sourceLabel(row.source)} · {date(row.registeredAt)}</span></span>
                    <span className="t-right"><ReferralBadge status={row.status} />{row.commission && <span className="t-xs d-block">{rupees(row.commission.amount)} · <CommissionBadge status={row.commission.reserved ? 'reserved' : row.commission.status} /></span>}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="t-sm t-dim">None yet.</p>}
          </section>

          <section>
            <h4 className="drawer-h">Withdrawals</h4>
            {data.withdrawals.length ? (
              <ul className="drawer-list">
                {data.withdrawals.map((row) => (
                  <li key={row.id}><span className="grow"><strong className="mono">{row.reference}</strong><span className="t-xs t-dim">{date(row.requested_at)}</span></span><span className="t-right"><strong>{rupees(row.amount_paisa)}</strong> <WithdrawalBadge status={row.status} /></span></li>
                ))}
              </ul>
            ) : <p className="t-sm t-dim">None yet.</p>}
          </section>

          {data.reviews.length > 0 && (
            <section>
              <h4 className="drawer-h">Risk reviews</h4>
              <ul className="drawer-list">
                {data.reviews.map((row) => (
                  <li key={row.id}><span className="grow"><strong className="mono">{row.reference}</strong><span className="t-xs t-dim">{row.reason}</span></span><span className="t-sm">{row.status}</span></li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h4 className="drawer-h">History</h4>
            <ul className="partner-feed">
              {data.activity.map((event) => (
                <li key={event.id}><span className={`partner-feed-dot kind-${event.kind}`} aria-hidden="true" /><span className="grow">{event.summary}</span><span className="t-xs t-dim">{ago(event.created_at)}</span></li>
              ))}
            </ul>
          </section>
        </div>
      )}
      {payout && partner && <PayoutDialog partnerId={partner.id} name={partner.name} onClose={() => setPayout(false)} onDone={(message) => { ok(message); setPayout(false); void reload(true); onChanged(); }} />}
    </Drawer>
  );
}

function PayoutDialog({ partnerId, name, onClose, onDone }: { partnerId: string; name: string; onClose: () => void; onDone: (message: string) => void }) {
  const [form, setForm] = useState({ kind: 'bank', bankName: '', title: name, account: '' });
  const [error, setError] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError({});
    try {
      const reply = await api.put<{ message: string }>(`/platform/marketing/partners/${partnerId}/payout-method`, form);
      onDone(reply.message);
    } catch (problem) {
      setError({ [problem instanceof ApiError && problem.field ? problem.field : 'account']: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="md" icon={<Landmark />} title="Change payout destination" subtitle={`Withdrawals for ${name} go here from now on. They are told at once.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => { void save(); }}>Save destination</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <SelectInput label="Method" value={form.kind} error={error.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} options={Object.entries(PAYOUT_LABELS).map(([value, label]) => ({ value, label }))} />
        {form.kind === 'bank' && <TextInput label="Bank" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />}
        <TextInput label="Account holder" value={form.title} error={error.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <TextInput label={form.kind === 'bank' ? 'Account number or IBAN' : 'Wallet number'} value={form.account} error={error.account} onChange={(e) => setForm({ ...form, account: e.target.value })} />
      </div>
    </Modal>
  );
}
