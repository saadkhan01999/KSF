/* ==========================================================================
   Platform › Resources (2.12.0)
   --------------------------------------------------------------------------
   Links the KSF team shares with every partner: training videos, brochures,
   banners and guides, each an HTTPS address. Publishing one tells every
   active partner; they find it under Marketing materials.
   ========================================================================== */

import { useState } from 'react';
import { ExternalLink, Library, Send, Trash2 } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useAction, useApiData } from '../../../hooks/useApi';
import { api, ApiError } from '../../../services/api';
import { Button, Card, ConfirmDialog, EmptyState, SelectInput, TableSkeleton, TextInput } from '../../../components/ui';
import { date } from '../../../utils/format';
import type { ResourceRow } from '../../../types/partner';
import { Crumbs } from '../../subscription/wallet-ui';

const KIND_LABELS: Record<string, string> = { video: 'Training video', brochure: 'Brochure', banner: 'Banner', guide: 'Guide', other: 'Other' };

export default function Resources() {
  const { can, ok } = useApp();
  const { busy, run } = useAction();
  const { data, loading, reload } = useApiData<{ data: ResourceRow[]; kinds: string[] }>('/platform/marketing/resources');
  const [form, setForm] = useState({ title: '', url: '', kind: 'video' });
  const [error, setError] = useState<Record<string, string>>({});
  const [publishing, setPublishing] = useState(false);
  const [removing, setRemoving] = useState<ResourceRow | null>(null);
  const manage = can('platform.marketing.manage');

  const publish = async () => {
    setPublishing(true);
    setError({});
    try {
      const reply = await api.post<{ message: string }>('/platform/marketing/resources', form);
      ok(reply.message);
      setForm({ title: '', url: '', kind: form.kind });
      void reload(true);
    } catch (problem) {
      setError({ [problem instanceof ApiError && problem.field ? problem.field : 'url']: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setPublishing(false);
    }
  };

  const remove = (row: ResourceRow) => run(() => api.delete<{ message: string }>(`/platform/marketing/resources/${row.id}`), (reply) => {
    ok(reply.message);
    setRemoving(null);
    void reload(true);
  });

  return (
    <>
      <Crumbs trail={[{ label: 'Super admin', to: '/platform' }, { label: 'Marketing', to: '/platform/marketing' }, { label: 'Resources' }]} separator="›" />
      <div className="page-head">
        <div>
          <h1>Resources</h1>
          <p className="sub">Training videos, brochures and banners partners see under Marketing materials.</p>
        </div>
      </div>
      {manage && (
        <Card icon={<Send size={18} />} title="Publish a resource" subtitle="Every active partner is told." className="mb-5">
          <div className="resource-form">
            <TextInput label="Name" placeholder="Introducing KSF in 3 minutes" value={form.title} error={error.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <TextInput label="HTTPS link" type="url" placeholder="https://…" value={form.url} error={error.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
            <SelectInput label="Kind" value={form.kind} error={error.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}
              options={(data?.kinds ?? Object.keys(KIND_LABELS)).map((value) => ({ value, label: KIND_LABELS[value] ?? value }))} />
            <Button variant="primary" loading={publishing} disabled={!form.title || !form.url} onClick={() => { void publish(); }}>Publish</Button>
          </div>
        </Card>
      )}
      <Card icon={<Library size={18} />} title="Shared resources" pad={false}>
        {loading && !data ? <TableSkeleton rows={4} columns={3} /> : data?.data.length ? (
          <div className="table-scroll">
            <table className="tbl responsive">
              <thead><tr><th>Resource</th><th>Link</th><th>Published</th><th className="t-right"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>
                {data.data.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-title"><div className="cell-main">{row.title}</div><div className="cell-sub">{KIND_LABELS[row.kind] ?? row.kind}</div></td>
                    <td data-label="Link"><a href={row.url} target="_blank" rel="noopener noreferrer" className="resource-url">{row.url.replace(/^https:\/\//, '')} <ExternalLink size={13} /></a></td>
                    <td data-label="Published">{date(row.created_at)}<div className="cell-sub">{row.created_by_name}</div></td>
                    <td data-label="Action" className="cell-actions">
                      {manage && <div className="row-actions"><button className="icon-btn" title="Remove" aria-label={`Remove ${row.title}`} onClick={() => setRemoving(row)}><Trash2 size={16} /></button></div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={<Library size={28} />} title="Nothing published yet" message="Add a training video, brochure or banner for your partners." />}
      </Card>
      <ConfirmDialog
        open={!!removing} onCancel={() => setRemoving(null)} loading={busy} onConfirm={() => { if (removing) void remove(removing); }}
        title="Remove this resource?" message={<>“{removing?.title}” disappears from every partner’s Marketing materials.</>} confirmLabel="Remove"
      />
    </>
  );
}
