/* ==========================================================================
   Partner › Follow-ups
   --------------------------------------------------------------------------
   Leads with a follow-up due today or overdue, then the week ahead. Complete
   records what was said, moves the stage if it changed, and sets the next
   date (or none, when the conversation is finished). Every completion is
   kept in the lead's history.
   ========================================================================== */

import { useState } from 'react';
import { CalendarCheck, CheckCircle2, Phone } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { usePartner } from '../../context/PartnerContext';
import { useApiData } from '../../hooks/useApi';
import { api, ApiError } from '../../services/api';
import { Button, Card, EmptyState, Modal, SelectInput, TableSkeleton, TextArea, TextInput } from '../../components/ui';
import { date, dateTime } from '../../utils/format';
import type { Lead, LeadStage } from '../../types/partner';
import { LEAD_SOURCE_LABELS, PartnerHead, STAGE_LABELS, StageBadge } from './partner-ui';

const STAGES: LeadStage[] = ['new', 'contacted', 'interested', 'demo', 'not-interested', 'registered'];

export default function FollowUps() {
  const { ok } = useApp();
  const { me, reload: reloadMe } = usePartner();
  const { data, loading, reload } = useApiData<{ today: string; due: Lead[]; upcoming: Lead[] }>('/partner/follow-ups');
  const [completing, setCompleting] = useState<Lead | null>(null);
  const canEdit = me?.data.status === 'active';

  const list = (rows: Lead[], overdueFrom?: string) => (
    <ul className="followups">
      {rows.map((lead) => (
        <li key={lead.id} className="followup">
          <div className="followup-main">
            <strong>{lead.pharmacy_name}</strong>
            <span className="t-dim t-sm">{lead.area}{lead.owner_name ? ` · ${lead.owner_name}` : ''} · {LEAD_SOURCE_LABELS[lead.source] ?? lead.source}</span>
            {lead.notes && <span className="t-sm followup-note">{lead.notes}</span>}
          </div>
          <div className="followup-side">
            <StageBadge stage={lead.stage} />
            <span className={`t-sm ${overdueFrom && (lead.next_follow_up ?? '') < overdueFrom ? 't-danger t-semi' : 't-dim'}`}>
              {overdueFrom && (lead.next_follow_up ?? '') < overdueFrom ? `Overdue since ${date(lead.next_follow_up)}` : date(lead.next_follow_up)}
            </span>
            <div className="row-tight">
              {lead.phone && <a className="btn btn-outline btn-sm" href={`tel:${lead.phone}`}><Phone size={14} /> Call</a>}
              {canEdit && <Button size="sm" variant="primary" icon={<CheckCircle2 size={14} />} onClick={() => setCompleting(lead)}>Complete</Button>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <PartnerHead title="Follow-ups" sub="Who to call today, and who is coming up this week." />
      {loading && !data ? <div className="table-wrap"><TableSkeleton rows={4} columns={3} /></div> : data && (
        <div className="col" style={{ gap: 20 }}>
          <Card icon={<CalendarCheck size={18} />} title="Due today" subtitle={`${data.due.length} lead${data.due.length === 1 ? '' : 's'}, including overdue`}>
            {data.due.length ? list(data.due, data.today) : <EmptyState title="Nothing due today" message="Set a next follow-up on a lead and it appears here on the day." />}
          </Card>
          <Card title="Next seven days" subtitle="Coming up">
            {data.upcoming.length ? list(data.upcoming) : <p className="t-sm t-dim">Nothing scheduled for the coming week.</p>}
          </Card>
        </div>
      )}
      {completing && data && (
        <CompleteDialog lead={completing} today={data.today} onClose={() => setCompleting(null)}
          onDone={(message) => { ok(message); setCompleting(null); void reload(true); void reloadMe(); }} />
      )}
    </>
  );
}

function CompleteDialog({ lead, today, onClose, onDone }: { lead: Lead; today: string; onClose: () => void; onDone: (message: string) => void }) {
  const [note, setNote] = useState('');
  const [stage, setStage] = useState<LeadStage>(lead.stage === 'new' ? 'contacted' : lead.stage);
  const [next, setNext] = useState('');
  const [error, setError] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError({});
    try {
      const reply = await api.post<{ message: string }>(`/partner/leads/${lead.id}/contact`, { note, stage, nextFollowUp: next || null });
      onDone(reply.message);
    } catch (problem) {
      setError({ [problem instanceof ApiError && problem.field ? problem.field : 'note']: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open onClose={onClose} size="md" icon={<CheckCircle2 />} title={`Follow-up with ${lead.pharmacy_name}`}
      subtitle="What was said, and when to talk again."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => { void save(); }}>Save follow-up</Button></>}
    >
      <div className="col" style={{ gap: 14 }}>
        <TextArea label="What happened" rows={3} autoFocus placeholder="Called the owner; wants a demo after Friday prayers." value={note} error={error.note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid-2">
          <SelectInput label="Stage now" value={stage} error={error.stage} onChange={(e) => setStage(e.target.value as LeadStage)} options={STAGES.map((value) => ({ value, label: STAGE_LABELS[value] }))} />
          <TextInput label="Next follow-up" type="date" min={today} value={next} error={error.nextFollowUp} hint="Leave empty if there is no next step." onChange={(e) => setNext(e.target.value)} />
        </div>
        {lead.history.length > 0 && (
          <div className="followup-history">
            <span className="lbl">History</span>
            <ul>
              {[...lead.history].reverse().slice(0, 5).map((entry) => (
                <li key={entry.at}><span className="t-dim t-xs">{dateTime(entry.at)}</span> {entry.note}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
