/* ==========================================================================
   Partner › Profile — before KSF approves a marketer
   --------------------------------------------------------------------------
   Step 1, "Complete your marketer profile": phone, city, the area they will
   cover, CNIC (optional), experience, and where commission is paid, with the
   partner terms to agree to. Sent, it waits as Pending for the Super Admin;
   a rejection comes back with the reason and the form can be sent again.
   While they wait, the three training questions can already be answered.
   ========================================================================== */

import { useEffect, useState } from 'react';
import { BadgeCheck, Clock3, FileWarning, Send, UserRoundPen } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { usePartner } from '../../context/PartnerContext';
import { api, ApiError } from '../../services/api';
import { Alert, Button, Card, Checkbox, SelectInput, TextArea, TextInput } from '../../components/ui';
import { DetailRow, StatusNote } from '../../components/account-ui';
import { date } from '../../utils/format';
import { PAYOUT_LABELS, PartnerStatusBadge } from './partner-ui';
import { TrainingQuiz } from './Training';

export default function PartnerProfile() {
  const { ok } = useApp();
  const { me, reload } = usePartner();
  const partner = me?.data;
  const [editing, setEditing] = useState(partner?.status === 'profile' || partner?.status === 'rejected');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const method = partner?.payoutMethods[0];
  const [form, setForm] = useState({
    phone: partner?.phone ?? '', city: partner?.city ?? '', territory: partner?.territory ?? '', cnic: '', experience: partner?.experience ?? '',
    kind: method?.kind ?? 'easypaisa', bankName: method?.bankName ?? '', title: method?.title ?? partner?.name ?? '', account: '', agree: false
  });

  useEffect(() => {
    if (partner?.status === 'profile' || partner?.status === 'rejected') setEditing(true);
  }, [partner?.status]);

  if (!partner) return null;
  const set = (key: keyof typeof form) => (value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setNotice(null);
    try {
      const reply = await api.put<{ message: string }>('/partner/profile', {
        phone: form.phone, city: form.city, territory: form.territory, cnic: form.cnic || undefined, experience: form.experience,
        payout: { kind: form.kind, bankName: form.bankName, title: form.title, account: form.account }, agree: form.agree
      });
      ok(reply.message);
      setEditing(false);
      await reload();
    } catch (problem) {
      if (problem instanceof ApiError && problem.field) {
        const field = { payoutKind: 'kind', payoutBank: 'bankName', payoutTitle: 'title', payoutAccount: 'account' }[problem.field] ?? problem.field;
        setErrors({ [field]: problem.message });
      } else {
        setNotice(problem instanceof Error ? problem.message : 'That did not work. Try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="partner-profile">
      <div className="page-head">
        <div>
          <h1>{partner.status === 'pending' && !editing ? 'Your profile is with KSF' : 'Complete your marketer profile'}</h1>
          <p className="sub">
            {partner.status === 'pending' && !editing
              ? 'KSF reads every application. You will hear by e-mail and here, and your referral code is issued on approval.'
              : 'Add your contact details and territory for review. Once approved, you can access your referral dashboard.'}
          </p>
        </div>
        <div className="actions"><PartnerStatusBadge status={partner.status} /></div>
      </div>

      <ol className="partner-steps" aria-label="Becoming a partner">
        <li className={partner.status === 'profile' || partner.status === 'rejected' ? 'is-current' : 'is-done'}><span><UserRoundPen size={16} /></span>Profile</li>
        <li className={partner.status === 'pending' ? 'is-current' : ''}><span><Clock3 size={16} /></span>KSF review</li>
        <li><span><BadgeCheck size={16} /></span>Referral code</li>
      </ol>

      {partner.status === 'rejected' && (
        <StatusNote tone="danger" icon={<FileWarning size={17} />} title="Your application was not approved">
          {partner.statusReason ?? 'KSF did not give a reason.'} Correct your profile below and send it again.
        </StatusNote>
      )}

      <div className="partner-profile-grid">
        {editing ? (
          <Card title="Your details" subtitle="KSF uses these to contact you and pay your commission.">
            <form className="col" style={{ gap: 16 }} onSubmit={submit} noValidate>
              {notice && <Alert tone="danger">{notice}</Alert>}
              <div className="grid-2">
                <TextInput label="Full name" value={partner.name} disabled hint="As you registered. KSF can correct it." />
                <TextInput label="E-mail" value={partner.email} disabled />
              </div>
              <div className="grid-2">
                <TextInput label="Mobile number" required inputMode="tel" autoComplete="tel" placeholder="0300 1234567" value={form.phone} error={errors.phone} onChange={(e) => set('phone')(e.target.value)} />
                <TextInput label="City" required autoComplete="address-level2" placeholder="Lahore" value={form.city} error={errors.city} onChange={(e) => set('city')(e.target.value)} />
              </div>
              <TextInput
                label="Territory you will cover" required placeholder="Lahore — Gulberg and Model Town"
                hint="The markets or areas where you will visit pharmacies." value={form.territory} error={errors.territory}
                onChange={(e) => set('territory')(e.target.value)}
              />
              <TextInput label="CNIC (optional)" inputMode="numeric" placeholder="35202-1234567-1" value={form.cnic} error={errors.cnic} onChange={(e) => set('cnic')(e.target.value)} hint={partner.cnic ? `On file: ${partner.cnic}. Leave empty to keep it.` : 'Helps KSF Finance confirm who is paid.'} />
              <TextArea label="Experience (optional)" rows={3} placeholder="Pharma sales, distribution, years in the market…" value={form.experience} error={errors.experience} onChange={(e) => set('experience')(e.target.value)} />

              <fieldset className="partner-fieldset">
                <legend>Where commission is paid</legend>
                <p className="t-sm t-dim">KSF Finance approves it with your profile. Only the last four digits are shown back to you.</p>
                <SelectInput
                  label="Method" value={form.kind} error={errors.kind} onChange={(e) => set('kind')(e.target.value)}
                  options={Object.entries(PAYOUT_LABELS).map(([value, label]) => ({ value, label }))}
                />
                {form.kind === 'bank' && (
                  <TextInput label="Bank" required placeholder="UBL, HBL, Meezan…" value={form.bankName} error={errors.bankName} onChange={(e) => set('bankName')(e.target.value)} />
                )}
                <div className="grid-2">
                  <TextInput label="Account holder’s name" required value={form.title} error={errors.title} onChange={(e) => set('title')(e.target.value)} />
                  <TextInput
                    label={form.kind === 'bank' ? 'Account number or IBAN' : `${PAYOUT_LABELS[form.kind]} number`} required autoComplete="off"
                    inputMode={form.kind === 'bank' ? 'text' : 'tel'} placeholder={form.kind === 'bank' ? 'PK36SCBL0000001123456702' : '0300 1234567'}
                    value={form.account} error={errors.account} onChange={(e) => set('account')(e.target.value)}
                    hint={method ? `On file: ${method.destination}. Enter it again to send.` : undefined}
                  />
                </div>
              </fieldset>

              <div className="partner-terms">
                <strong>Partner terms, in short</strong>
                <ul>
                  <li>Commission is paid only on a referred pharmacy’s first verified paid subscription, after the hold period. Trials and renewals earn nothing.</li>
                  <li>Refunds reverse commission; a refund after payout is taken off your next withdrawal.</li>
                  <li>Never refer your own pharmacy, invent registrations or promise discounts KSF does not offer. Suspected duplicates pause payouts while KSF reviews them.</li>
                  <li>Store a pharmacy’s contact details only with their permission.</li>
                </ul>
                <Checkbox checked={form.agree} onChange={set('agree')} label="I agree to the KSF partner terms." />
                {errors.agree && <p className="partner-error">{errors.agree}</p>}
              </div>

              <div className="row" style={{ justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                {partner.status === 'pending' && <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>}
                <Button type="submit" variant="primary" icon={<Send size={16} />} loading={busy} disabled={!form.agree}>Send for review</Button>
              </div>
            </form>
          </Card>
        ) : (
          <Card title="What you sent" subtitle={partner.submittedAt ? `Sent on ${date(partner.submittedAt)}` : undefined}
            actions={<Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit and send again</Button>}>
            <dl className="detail-list">
              <DetailRow label="Name">{partner.name}</DetailRow>
              <DetailRow label="Mobile">{partner.phone ?? '—'}</DetailRow>
              <DetailRow label="City">{partner.city ?? '—'}</DetailRow>
              <DetailRow label="Territory">{partner.territory ?? '—'}</DetailRow>
              <DetailRow label="CNIC">{partner.cnic ?? '—'}</DetailRow>
              <DetailRow label="Paid to">{method ? `${PAYOUT_LABELS[method.kind]} · ${method.destination}` : '—'}</DetailRow>
            </dl>
          </Card>
        )}

        <div className="col" style={{ gap: 16 }}>
          {partner.status === 'pending' && !editing && (
            <StatusNote tone="info" icon={<Clock3 size={17} />} title="Waiting for KSF">
              Most applications are read within two working days. Nothing else is needed from you.
            </StatusNote>
          )}
          {me && <TrainingQuiz questions={me.training} answers={partner.training.answers} done={partner.training.done} correct={partner.training.correct} onChange={reload} compact />}
        </div>
      </div>
    </div>
  );
}
