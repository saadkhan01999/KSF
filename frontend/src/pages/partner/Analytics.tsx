/* ==========================================================================
   Partner › Analytics
   --------------------------------------------------------------------------
   A monthly report for any of the last twelve months: registrations, first
   payments, commission, new leads and follow-ups due; the lead funnel from
   the partner's own CRM; and registrations by source for the month. The
   report downloads as a CSV for a spreadsheet.
   ========================================================================== */

import { useState } from 'react';
import { Download, Filter, Radio } from 'lucide-react';
import { useApiData } from '../../hooks/useApi';
import { Button, Card, CardSkeleton, EmptyState, SelectInput, StatCard } from '../../components/ui';
import { downloadCsv, number, percent, rupees } from '../../utils/format';
import type { PartnerAnalytics } from '../../types/partner';
import { PartnerHead, STAGE_LABELS, monthName } from './partner-ui';

export default function Analytics() {
  const [month, setMonth] = useState('');
  const { data, loading, reload } = useApiData<PartnerAnalytics>(`/partner/analytics${month ? `?month=${month}` : ''}`, [month]);
  const funnelMax = Math.max(1, ...(data?.funnel.map((row) => row.count) ?? [1]));

  const exportReport = () => {
    if (!data) return;
    downloadCsv(`ksf-partner-report-${data.month}`, [
      { figure: 'Registrations', value: data.report.registrations },
      { figure: 'First payments', value: data.report.firstPayments },
      { figure: 'Commission (Rs)', value: data.report.commission / 100 },
      { figure: 'New leads', value: data.report.newLeads },
      { figure: 'Follow-ups due by month end', value: data.report.followUpsDue },
      ...data.funnel.map((row) => ({ figure: `Leads: ${STAGE_LABELS[row.stage]}`, value: row.count })),
      ...data.sources.map((row) => ({ figure: `Registrations from ${row.label}`, value: row.registrations }))
    ]);
  };

  return (
    <>
      <PartnerHead
        title="Analytics" sub="Your month in figures: registrations, first payments, leads and where they came from."
        actions={data && (
          <>
            <SelectInput
              aria-label="Month" wrapClass="partner-month" value={data.month} onChange={(e) => setMonth(e.target.value)}
              options={data.months.map((value) => ({ value, label: monthName(value) }))}
            />
            <Button variant="outline" icon={<Download size={16} />} onClick={exportReport}>Download</Button>
          </>
        )}
      />
      {loading && !data && <CardSkeleton count={4} />}
      {!loading && !data && <EmptyState title="The report could not be loaded" action={<Button onClick={() => { void reload(); }}>Try again</Button>} />}
      {data && (
        <>
          <h2 className="partner-section-title">{monthName(data.month)}</h2>
          <div className="grid grid-4 mb-5 partner-cards">
            <StatCard label="Registrations" value={number(data.report.registrations)} hint="Pharmacies that joined this month" />
            <StatCard label="First payments" value={number(data.report.firstPayments)} tone="info" hint="Verified this month" />
            <StatCard label="Commission" value={rupees(data.report.commission)} hint="On this month’s first payments" />
            <StatCard label="Follow-ups due" value={number(data.report.followUpsDue)} tone="gold" hint={`${number(data.report.newLeads)} new leads this month`} />
          </div>

          <div className="grid grid-2 partner-pair">
            <Card icon={<Filter size={18} />} title="Lead funnel" subtitle="Your leads by stage, today">
              <ul className="funnel">
                {data.funnel.map((row) => (
                  <li key={row.stage}>
                    <span className="funnel-label">{STAGE_LABELS[row.stage]}</span>
                    <span className="funnel-bar"><i style={{ width: `${Math.max(2, (row.count / funnelMax) * 100)}%` }} /></span>
                    <strong className="funnel-n">{number(row.count)}</strong>
                  </li>
                ))}
              </ul>
            </Card>
            <Card icon={<Radio size={18} />} title="Registration sources" subtitle={`Pharmacies that joined in ${monthName(data.month)}`} pad={false}>
              {data.sources.length ? (
                <div className="table-scroll">
                  <table className="tbl responsive">
                    <thead><tr><th>Source</th><th className="t-right">Joined</th><th className="t-right">Paid</th><th className="t-right">Conversion</th></tr></thead>
                    <tbody>
                      {data.sources.map((row) => (
                        <tr key={row.key}>
                          <td className="cell-title"><span className="cell-main">{row.label}</span></td>
                          <td data-label="Joined" className="t-right">{number(row.registrations)}</td>
                          <td data-label="Paid" className="t-right">{number(row.paid)}</td>
                          <td data-label="Conversion" className="t-right">{percent(row.conversion)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <EmptyState title="No registrations this month" />}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
