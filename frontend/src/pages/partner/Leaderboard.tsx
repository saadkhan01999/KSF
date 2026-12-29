/* ==========================================================================
   Partner › Leaderboard
   --------------------------------------------------------------------------
   Active partners ranked by verified paid conversions in a month. Other
   partners appear by first name and initial ("Hira M.") with their city;
   the signed-in partner shows as "You". Equal counts share a rank.
   ========================================================================== */

import { useState } from 'react';
import { Medal, Trophy } from 'lucide-react';
import { useApiData } from '../../hooks/useApi';
import { usePartner } from '../../context/PartnerContext';
import { Card, EmptyState, SelectInput, TableSkeleton } from '../../components/ui';
import { number } from '../../utils/format';
import type { LeaderboardReply } from '../../types/partner';
import { PartnerHead, monthName } from './partner-ui';

/** This month and the eleven before it, by the calendar in Pakistan (UTC+5), as the server counts them. */
const recentMonths = (): string[] => {
  const now = new Date(Date.now() + 5 * 3_600_000);
  return Array.from({ length: 12 }, (_, back) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7));
};

export default function Leaderboard() {
  const [month, setMonth] = useState(recentMonths()[0]);
  const { data, loading } = useApiData<LeaderboardReply>(`/partner/leaderboard?month=${month}`, [month]);
  const { me } = usePartner();
  /* The tier a count reaches, from KSF's saved policy. */
  const levelOf = (conversions: number): string => (conversions < 1 ? '—'
    : [...(me?.policy.tiers ?? [])].sort((a, b) => a.from - b.from).filter((tier) => conversions >= tier.from).pop()?.name ?? '—');

  return (
    <>
      <PartnerHead
        title="Leaderboard" sub="Monthly verified conversions across KSF partners."
        actions={<SelectInput aria-label="Month" wrapClass="partner-month" value={month} onChange={(e) => setMonth(e.target.value)} options={recentMonths().map((value) => ({ value, label: monthName(value) }))} />}
      />
      {data?.you && (
        <div className="leader-you">
          <Trophy size={20} aria-hidden="true" />
          <span>You are <strong>#{data.you.rank}</strong> of {number(data.partners)} with <strong>{number(data.you.conversions)}</strong> paid conversion{data.you.conversions === 1 ? '' : 's'} in {monthName(data.month)}.</span>
        </div>
      )}
      <Card pad={false}>
        {loading && !data ? <TableSkeleton rows={6} columns={4} /> : data?.data.length ? (
          <div className="table-scroll">
            <table className="tbl responsive leaderboard">
              <thead><tr><th>Rank</th><th>Partner</th><th>City</th><th>Level</th><th className="t-right">Conversions</th></tr></thead>
              <tbody>
                {data.data.map((row, index) => (
                  <tr key={`${row.rank}-${index}`} className={row.you ? 'is-selected' : ''}>
                    <td className="cell-title"><span className={`rank rank-${row.rank}`}>{row.rank <= 3 ? <Medal size={15} aria-hidden="true" /> : null}#{row.rank}</span></td>
                    <td data-label="Partner" className="t-semi">{row.name}</td>
                    <td data-label="City">{row.city ?? '—'}</td>
                    <td data-label="Level">{levelOf(row.conversions)}</td>
                    <td data-label="Conversions" className="t-right t-semi">{number(row.conversions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={<Trophy size={28} />} title="No partners to rank yet" />}
      </Card>
    </>
  );
}
