/* ==========================================================================
   Partner › Campaigns
   --------------------------------------------------------------------------
   The campaign link builder: name a campaign, choose where it will be shared,
   and get the referral link tagged with both, so every pharmacy that comes
   through it is counted under that campaign and channel. Below, how each
   campaign and each channel has done, all time.
   ========================================================================== */

import { useState } from 'react';
import { Check, Copy, Link2, Megaphone, QrCode, Radio } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApiData } from '../../hooks/useApi';
import { Button, Card, EmptyState, SelectInput, TableSkeleton, TextInput } from '../../components/ui';
import { number, percent, rupees } from '../../utils/format';
import type { CampaignsReply } from '../../types/partner';
import { PartnerHead, SOURCE_LABELS, taggedLink, useCopy } from './partner-ui';

const CHANNELS = ['whatsapp', 'facebook', 'email', 'counter', 'visit', 'qr', 'link'];

export default function Campaigns() {
  const navigate = useNavigate();
  const { data, loading } = useApiData<CampaignsReply>('/partner/campaigns');
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('whatsapp');
  const [copied, copy] = useCopy();
  const link = data?.link ? taggedLink(data.link, channel, name || undefined) : '';

  return (
    <>
      <PartnerHead title="Campaigns" sub="Tag your link by campaign and channel, then see what each one brought in." />
      <div className="grid grid-2 mb-5 partner-pair">
        <Card icon={<Link2 size={18} />} title="Campaign link builder" subtitle="Registrations through this link are counted under the campaign and channel.">
          <div className="col" style={{ gap: 14 }}>
            <TextInput label="Campaign name" placeholder="Eid offer Gulberg" value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} hint="Short and plain: it becomes part of the link." />
            <SelectInput label="Where you will share it" value={channel} onChange={(e) => setChannel(e.target.value)} options={CHANNELS.map((value) => ({ value, label: SOURCE_LABELS[value] }))} />
            <div className="campaign-link">
              <code>{link || 'Your link appears once your code is issued.'}</code>
              <div className="row-tight">
                <Button size="sm" variant="primary" disabled={!link} icon={copied === 'link' ? <Check size={14} /> : <Copy size={14} />} onClick={() => copy(link, 'link')}>Copy link</Button>
                <Button size="sm" variant="outline" disabled={!link} icon={<QrCode size={14} />} onClick={() => navigate(`/partner/materials?tab=qr&src=${channel}&campaign=${encodeURIComponent(name)}`)}>QR code</Button>
              </div>
            </div>
          </div>
        </Card>
        <Card icon={<Radio size={18} />} title="Channel performance" subtitle="All time" pad={false}>
          {loading && !data ? <TableSkeleton rows={4} columns={4} /> : data?.channels.length ? (
            <div className="table-scroll">
              <table className="tbl responsive">
                <thead><tr><th>Channel</th><th className="t-right">Joined</th><th className="t-right">Paid</th><th className="t-right">Conversion</th><th className="t-right">Commission</th></tr></thead>
                <tbody>
                  {data.channels.map((row) => (
                    <tr key={row.key}>
                      <td className="cell-title"><span className="cell-main">{row.label}</span></td>
                      <td data-label="Joined" className="t-right">{number(row.registrations)}</td>
                      <td data-label="Paid" className="t-right">{number(row.paid)}</td>
                      <td data-label="Conversion" className="t-right">{percent(row.conversion)}</td>
                      <td data-label="Commission" className="t-right t-semi">{rupees(row.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title="No registrations yet" />}
        </Card>
      </div>
      <Card icon={<Megaphone size={18} />} title="Your campaigns" subtitle="Registrations that came through a campaign link" pad={false}>
        {loading && !data ? <TableSkeleton rows={4} columns={5} /> : data?.campaigns.length ? (
          <div className="table-scroll">
            <table className="tbl responsive">
              <thead><tr><th>Campaign</th><th>Channels</th><th className="t-right">Joined</th><th className="t-right">Paid</th><th className="t-right">Commission</th></tr></thead>
              <tbody>
                {data.campaigns.map((row) => (
                  <tr key={row.name}>
                    <td className="cell-title"><span className="cell-main">{row.name}</span></td>
                    <td data-label="Channels">{row.sources.join(', ')}</td>
                    <td data-label="Joined" className="t-right">{number(row.registrations)}</td>
                    <td data-label="Paid" className="t-right">{number(row.paid)}</td>
                    <td data-label="Commission" className="t-right t-semi">{rupees(row.commission)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No campaign registrations yet" message="Build a link above and share it; registrations through it show here." />}
      </Card>
    </>
  );
}
