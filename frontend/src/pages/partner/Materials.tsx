/* ==========================================================================
   Partner › Marketing materials
   --------------------------------------------------------------------------
   Five ways to share, each tagged with where it is shared (and, if given, a
   campaign) so a registration is counted against it: the referral link, a
   QR code to save or print, a WhatsApp message, an e-mail invitation and a
   counter poster that prints on A4. Below, the training videos, brochures
   and banners the KSF team has published for partners.
   ========================================================================== */

import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, CirclePlay, Copy, Download, ExternalLink, FileImage, Library, Mail, MessageCircle, Printer } from 'lucide-react';
import { useApiData } from '../../hooks/useApi';
import { Button, Card, EmptyState, Tabs, TextArea, TextInput } from '../../components/ui';
import { CopyField } from '../../components/account-ui';
import { QrCode as Qr, downloadDataUrl, qrPng } from '../../components/qr';
import { PrintSheet, printSheet } from '../../components/print';
import { date } from '../../utils/format';
import type { ResourceRow } from '../../types/partner';
import { PartnerHead, shareMessage, taggedLink, useCopy } from './partner-ui';

type Tab = 'link' | 'qr' | 'whatsapp' | 'email' | 'poster';
const TAB_SOURCE: Record<Tab, string> = { link: 'link', qr: 'qr', whatsapp: 'whatsapp', email: 'email', poster: 'counter' };
const KIND_LABELS: Record<string, string> = { video: 'Training video', brochure: 'Brochure', banner: 'Banner', guide: 'Guide', other: 'Resource' };

export default function Materials() {
  const [params] = useSearchParams();
  const { data, loading } = useApiData<{ code: string | null; link: string | null; name: string; phone: string | null; data: ResourceRow[] }>('/partner/resources');
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'link');
  const [campaign, setCampaign] = useState(params.get('campaign') ?? '');
  const [copied, copy] = useCopy();
  const code = data?.code ?? '';
  const link = data?.link ? taggedLink(data.link, (tab === 'qr' && params.get('src')) || TAB_SOURCE[tab], campaign || undefined) : '';
  const message = code ? shareMessage(code, link, data?.name) : '';
  const emailBody = code ? `Assalam-o-alaikum,\n\nI work with KSF Pharmacy, a pharmacy management system for stock, expiry dates, sales, staff and reports.\n\nYour pharmacy can use the complete system free for 15 days. No card is needed and nothing is charged when the trial ends.\n\nRegister here: ${link}\nReferral code: ${code}\n\nI am happy to show you around in person.\n\n${data?.name ?? ''}${data?.phone ? `\n${data.phone}` : ''}\nKSF partner` : '';

  return (
    <>
      <PartnerHead title="Marketing materials" sub="Your link, QR code and ready-made messages, each counted by where you share it." />
      {!loading && !code && <EmptyState title="Your code is not issued yet" message="Materials open once KSF approves your profile." />}
      {code && (
        <>
          <Tabs<Tab>
            value={tab} onChange={setTab}
            tabs={[
              { value: 'link', label: 'Referral link' }, { value: 'qr', label: 'QR code' }, { value: 'whatsapp', label: 'WhatsApp message' },
              { value: 'email', label: 'Email invitation' }, { value: 'poster', label: 'Counter poster' }
            ]}
          />
          <div className="materials-grid mb-5">
            <Card>
              <div className="col" style={{ gap: 14 }}>
                <TextInput label="Campaign (optional)" placeholder="Eid offer Gulberg" value={campaign} onChange={(e) => setCampaign(e.target.value.slice(0, 40))} hint="Registrations through these materials are counted under it." />
                {tab === 'link' && (
                  <>
                    <CopyField label="Your referral link" value={link} />
                    <CopyField label="Your code" value={code} hint="For pharmacies that type it on the sign-up page." />
                  </>
                )}
                {tab === 'qr' && (
                  <div className="qr-block">
                    <Qr text={link} size={220} label={`QR code for ${link}`} />
                    <div className="col" style={{ gap: 10 }}>
                      <p className="t-sm">Scanning opens the sign-up page with your code filled in, counted as a QR registration.</p>
                      <Button variant="primary" icon={<Download size={16} />} onClick={() => downloadDataUrl(qrPng(link, `Code ${code}`), `ksf-${code.toLowerCase()}-qr.png`)}>Save QR code</Button>
                      <Button variant="outline" icon={copied === 'qr' ? <Check size={16} /> : <Copy size={16} />} onClick={() => copy(link, 'qr')}>Copy link</Button>
                    </div>
                  </div>
                )}
                {tab === 'whatsapp' && (
                  <>
                    <TextArea label="Message" rows={7} readOnly value={message} />
                    <div className="share-buttons">
                      <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> Open WhatsApp</a>
                      <Button variant="outline" icon={copied === 'wa' ? <Check size={16} /> : <Copy size={16} />} onClick={() => copy(message, 'wa')}>Copy message</Button>
                    </div>
                  </>
                )}
                {tab === 'email' && (
                  <>
                    <TextInput label="Subject" readOnly value="KSF Pharmacy: 15 days of the full system, free" />
                    <TextArea label="Message" rows={10} readOnly value={emailBody} />
                    <div className="share-buttons">
                      <a className="btn btn-primary" href={`mailto:?subject=${encodeURIComponent('KSF Pharmacy: 15 days of the full system, free')}&body=${encodeURIComponent(emailBody)}`}><Mail size={16} /> Open e-mail</a>
                      <Button variant="outline" icon={copied === 'em' ? <Check size={16} /> : <Copy size={16} />} onClick={() => copy(emailBody, 'em')}>Copy message</Button>
                    </div>
                  </>
                )}
                {tab === 'poster' && (
                  <div className="share-buttons">
                    <Button variant="primary" icon={<Printer size={16} />} onClick={printSheet}>Print poster (A4)</Button>
                    <Button variant="outline" icon={<Download size={16} />} onClick={() => downloadDataUrl(qrPng(link, `Code ${code}`), `ksf-${code.toLowerCase()}-poster-qr.png`)}>Save the QR</Button>
                  </div>
                )}
              </div>
            </Card>
            <Poster link={tab === 'poster' || !data?.link ? link : taggedLink(data.link, 'counter', campaign || undefined)} code={code} name={data?.name} phone={data?.phone} />
          </div>
          {tab === 'poster' && (
            <PrintSheet title="KSF Pharmacy" subtitle="Counter poster">
              <Poster link={link} code={code} name={data?.name} phone={data?.phone} printed />
            </PrintSheet>
          )}
        </>
      )}
      <Card icon={<Library size={18} />} title="Shared resources" subtitle="Published by the KSF team" pad={false}>
        {data?.data.length ? (
          <ul className="resource-list">
            {data.data.map((row) => (
              <li key={row.id}>
                <span className="resource-icon" aria-hidden="true">{row.kind === 'video' ? <CirclePlay size={16} /> : <FileImage size={16} />}</span>
                <span className="grow"><strong>{row.title}</strong><span className="t-xs t-dim">{KIND_LABELS[row.kind] ?? 'Resource'} · {date(row.created_at)}</span></span>
                <a className="btn btn-outline btn-sm" href={row.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Open</a>
              </li>
            ))}
          </ul>
        ) : <div className="card-body"><p className="t-sm t-dim">Nothing published yet. KSF adds training videos, brochures and banners here.</p></div>}
      </Card>
    </>
  );
}

/** The counter poster: shown beside the tools, and printed on A4 from the Counter poster tab. */
function Poster({ link, code, name, phone, printed }: { link: string; code: string; name?: string; phone?: string | null; printed?: boolean }) {
  return (
    <div className={`poster ${printed ? 'is-printed' : ''}`} aria-label="Counter poster preview">
      <span className="poster-brand">KSF Pharmacy</span>
      <h3>Run your pharmacy with confidence</h3>
      <p>Stock, expiry dates, sales and staff in one place.</p>
      <strong className="poster-offer">15 days free · no card needed</strong>
      <Qr text={link} size={printed ? 300 : 150} label="QR code" />
      <span className="poster-code">Scan, or use code <b>{code}</b></span>
      {name && <span className="poster-name">{name}{phone ? ` · ${phone}` : ''}</span>}
    </div>
  );
}
