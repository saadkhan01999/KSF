/* ==========================================================================
   Partner › Leads
   --------------------------------------------------------------------------
   The partner's own list of pharmacies they are working on: the pharmacy,
   area, owner, phone, where the lead came from, its stage, the last contact
   and the next follow-up, with notes. Adding one needs the pharmacy's
   permission to keep its details; the same pharmacy in the same area cannot
   be added twice. A lead whose phone or e-mail later registers is marked
   Registered by the server on its own.
   ========================================================================== */

import { useState } from 'react';
import { ClipboardCheck, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { usePartner } from '../../context/PartnerContext';
import { useAction, useApiData } from '../../hooks/useApi';
import { api, ApiError } from '../../services/api';
import { Button, Checkbox, ConfirmDialog, EmptyState, Modal, SearchField, SelectInput, TableSkeleton, TextArea, TextInput, Tabs } from '../../components/ui';
import { date, downloadCsv, number } from '../../utils/format';
import type { Lead, LeadStage } from '../../types/partner';
import { LEAD_SOURCE_LABELS, PartnerHead, STAGE_LABELS, StageBadge } from './partner-ui';

interface LeadsReply { data: Lead[]; stages: LeadStage[]; sources: string[]; today: string }

const EMPTY = { pharmacyName: '', area: '', ownerName: '', phone: '', email: '', source: 'visit', stage: 'new' as LeadStage, nextFollowUp: '', notes: '', consent: false };

export default function Leads() {
  const { ok } = useApp();
  const { me, reload: reloadMe } = usePartner();
  const { busy, run } = useAction();
  const { data, loading, reload } = useApiData<LeadsReply>('/partner/leads');
  const [stage, setStage] = useState<'all' | LeadStage>('all');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Lead | 'new' | null>(null);
  const [removing, setRemoving] = useState<Lead | null>(null);
  const canEdit = me?.data.status === 'active';

  const rows = (data?.data ?? []).filter((row) => (stage === 'all' || row.stage === stage)
    && (!q || `${row.pharmacy_name} ${row.area} ${row.owner_name ?? ''} ${row.phone ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const count = (key: LeadStage) => (data?.data ?? []).filter((row) => row.stage === key).length;

  const remove = (lead: Lead) => run(() => api.delete<{ message: string }>(`/partner/leads/${lead.id}`), (reply) => {
    ok(reply.message);
    setRemoving(null);
    void reload(true);
    void reloadMe();
  });

  const exportRows = () => downloadCsv('ksf-leads', rows.map((row) => ({
    pharmacy: row.pharmacy_name, area: row.area, owner: row.owner_name ?? '', phone: row.phone ?? '', email: row.email ?? '',
    source: LEAD_SOURCE_LABELS[row.source] ?? row.source, stage: STAGE_LABELS[row.stage], last_contact: row.last_contact_at?.slice(0, 10) ?? '',
    next_follow_up: row.next_follow_up ?? '', notes: row.notes ?? ''
  })));

  return (
    <>
      <PartnerHead
        title="Leads" sub="Pharmacies you are talking to. Keep the stage and the next follow-up current."
        actions={(
          <>
            <Button variant="outline" icon={<Download size={16} />} onClick={exportRows} disabled={!rows.length}>Export</Button>
            {canEdit && <Button variant="secondary" icon={<Plus size={16} />} onClick={() => setEditing('new')}>Add lead</Button>}
          </>
        )}
      />
      <Tabs
        value={stage} onChange={setStage}
        tabs={[{ value: 'all', label: 'All', count: data?.data.length }, ...(data?.stages ?? []).map((key) => ({ value: key, label: STAGE_LABELS[key], count: count(key) }))]}
      />
      <div className="toolbar"><SearchField value={q} onChange={setQ} placeholder="Search pharmacy, area, owner or phone…" /></div>
      <div className="table-wrap">
        {loading && !data ? <TableSkeleton rows={6} columns={6} /> : !rows.length ? (
          <EmptyState icon={<ClipboardCheck size={28} />} title={data?.data.length ? 'No lead matches' : 'No leads yet'}
            message={data?.data.length ? 'Try another stage or search.' : 'Add the pharmacies you visit or message, and when to follow up.'}
            action={canEdit && !data?.data.length ? <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing('new')}>Add your first lead</Button> : undefined} />
        ) : (
          <div className="table-scroll">
            <table className="tbl responsive">
              <thead><tr><th>Pharmacy</th><th>Owner / contact</th><th>Source</th><th>Stage</th><th>Last contact</th><th>Next follow-up</th><th className="t-right"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((row) => {
                  const overdue = row.next_follow_up && data && row.next_follow_up < data.today && !['registered', 'not-interested'].includes(row.stage);
                  return (
                    <tr key={row.id}>
                      <td className="cell-title"><div className="cell-main">{row.pharmacy_name}</div><div className="cell-sub">{row.area}</div></td>
                      <td data-label="Owner / contact">{row.owner_name ?? '—'}{row.phone && <div className="cell-sub"><a href={`tel:${row.phone}`}>{row.phone}</a></div>}</td>
                      <td data-label="Source">{LEAD_SOURCE_LABELS[row.source] ?? row.source}</td>
                      <td data-label="Stage"><StageBadge stage={row.stage} /></td>
                      <td data-label="Last contact">{date(row.last_contact_at)}</td>
                      <td data-label="Next follow-up" className={overdue ? 't-danger t-semi' : ''}>{row.next_follow_up ? date(row.next_follow_up) : '—'}{overdue ? <div className="cell-sub">Overdue</div> : null}</td>
                      <td data-label="Actions" className="cell-actions">
                        {canEdit && (
                          <div className="row-actions">
                            <button className="icon-btn" aria-label={`Edit ${row.pharmacy_name}`} title="Edit" onClick={() => setEditing(row)}><Pencil size={16} /></button>
                            <button className="icon-btn" aria-label={`Remove ${row.pharmacy_name}`} title="Remove" onClick={() => setRemoving(row)}><Trash2 size={16} /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && <p className="t-xs t-dim mt-3">{number(rows.length)} of {number(data.data.length)} leads.</p>}

      {editing && data && (
        <LeadForm
          lead={editing === 'new' ? null : editing} stages={data.stages} sources={data.sources} today={data.today}
          onClose={() => setEditing(null)}
          onSaved={(message) => { ok(message); setEditing(null); void reload(true); void reloadMe(); }}
        />
      )}
      <ConfirmDialog
        open={!!removing} onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) void remove(removing); }} loading={busy}
        title="Remove this lead?" message={<>“{removing?.pharmacy_name}” and its notes are deleted. A pharmacy that already registered stays credited to you.</>}
        confirmLabel="Remove lead"
      />
    </>
  );
}

function LeadForm({ lead, stages, sources, today, onClose, onSaved }: {
  lead: Lead | null; stages: LeadStage[]; sources: string[]; today: string; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [form, setForm] = useState(lead ? {
    pharmacyName: lead.pharmacy_name, area: lead.area, ownerName: lead.owner_name ?? '', phone: lead.phone ?? '', email: lead.email ?? '',
    source: lead.source, stage: lead.stage, nextFollowUp: lead.next_follow_up ?? '', notes: lead.notes ?? '', consent: true
  } : EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const body = { ...form, nextFollowUp: form.nextFollowUp || null };
      const reply = lead
        ? await api.patch<{ message: string }>(`/partner/leads/${lead.id}`, body)
        : await api.post<{ message: string }>('/partner/leads', body);
      onSaved(reply.message);
    } catch (problem) {
      setErrors({ [problem instanceof ApiError && problem.field ? problem.field : 'form']: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} size="lg" icon={<ClipboardCheck />} title={lead ? 'Edit lead' : 'Add lead'}
      subtitle="Only you see your leads."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => { void save(); }} disabled={!form.consent}>{lead ? 'Save lead' : 'Add lead'}</Button></>}
    >
      <div className="col" style={{ gap: 14 }}>
        {errors.form && <p className="partner-error">{errors.form}</p>}
        <div className="grid-2">
          <TextInput label="Pharmacy" required autoFocus value={form.pharmacyName} error={errors.pharmacyName} onChange={(e) => set('pharmacyName')(e.target.value)} />
          <TextInput label="Area or city" required placeholder="Gulberg, Lahore" value={form.area} error={errors.area} onChange={(e) => set('area')(e.target.value)} />
        </div>
        <div className="grid-2">
          <TextInput label="Owner or contact" value={form.ownerName} error={errors.ownerName} onChange={(e) => set('ownerName')(e.target.value)} />
          <TextInput label="Phone" inputMode="tel" placeholder="0300 1234567" value={form.phone} error={errors.phone} onChange={(e) => set('phone')(e.target.value)} />
        </div>
        <div className="grid-2">
          <TextInput label="E-mail" type="email" value={form.email} error={errors.email} onChange={(e) => set('email')(e.target.value)} />
          <SelectInput label="Source" value={form.source} error={errors.source} onChange={(e) => set('source')(e.target.value)} options={sources.map((value) => ({ value, label: LEAD_SOURCE_LABELS[value] ?? value }))} />
        </div>
        <div className="grid-2">
          <SelectInput label="Stage" value={form.stage} error={errors.stage} onChange={(e) => set('stage')(e.target.value)} options={stages.map((value) => ({ value, label: STAGE_LABELS[value] }))} />
          <TextInput label="Next follow-up" type="date" min={today} value={form.nextFollowUp} error={errors.nextFollowUp} onChange={(e) => set('nextFollowUp')(e.target.value)} />
        </div>
        <TextArea label="Notes" rows={3} value={form.notes} error={errors.notes} onChange={(e) => set('notes')(e.target.value)} />
        {!lead && (
          <>
            <Checkbox checked={form.consent} onChange={set('consent')} label="Confirm permission to store contact information." hint="The pharmacy agreed that you keep these details to follow up." />
            {errors.consent && <p className="partner-error">{errors.consent}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
