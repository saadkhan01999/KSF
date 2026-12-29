/* ==========================================================================
   Partner › My account
   --------------------------------------------------------------------------
   Who the partner is to KSF: name, status, territory, code and link, rate,
   target and the payout destination (masked). The phone and city can be
   kept current here; the territory and payout details change through KSF.
   Password, two-step sign-in, devices and appearance are on the shared
   account page.
   ========================================================================== */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Palette, ShieldCheck, UserRound } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { usePartner } from '../../context/PartnerContext';
import { api, ApiError } from '../../services/api';
import { Button, Card, TextInput } from '../../components/ui';
import { CopyField, DetailRow } from '../../components/account-ui';
import { date } from '../../utils/format';
import { PAYOUT_LABELS, PartnerHead, PartnerStatusBadge } from './partner-ui';

export default function PartnerAccount() {
  const navigate = useNavigate();
  const { ok, user } = useApp();
  const { me, reload } = usePartner();
  const partner = me?.data;
  const [phone, setPhone] = useState(partner?.phone ?? '');
  const [city, setCity] = useState(partner?.city ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (!partner || !me) return null;

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const reply = await api.patch<{ message: string }>('/partner/account', { phone, city });
      ok(reply.message);
      await reload();
    } catch (problem) {
      setErrors({ [problem instanceof ApiError && problem.field ? problem.field : 'phone']: problem instanceof Error ? problem.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PartnerHead title="My account" sub="Your partner details with KSF." />
      <div className="grid grid-2 partner-pair">
        <Card icon={<UserRound size={18} />} title={partner.name} subtitle={partner.email} actions={<PartnerStatusBadge status={partner.status} />}>
          <dl className="detail-list">
            <DetailRow label="Role">Marketing partner</DetailRow>
            <DetailRow label="Territory">{partner.territory ?? '—'}</DetailRow>
            <DetailRow label="Partner since">{date(partner.approvedAt)}</DetailRow>
            <DetailRow label="Commission">{partner.rateOverride > 0 ? `${partner.rateOverride}% (your own rate)` : `By tier, ${me.policy.tiers.map((tier) => `${tier.rate}%`).join(' – ')}`}</DetailRow>
            <DetailRow label="Monthly target">{partner.monthlyTarget ? `${partner.monthlyTarget} paid conversions` : 'Not set'}</DetailRow>
            <DetailRow label="Payout destination">
              {partner.payoutMethods[0] ? `${PAYOUT_LABELS[partner.payoutMethods[0].kind]} · ${partner.payoutMethods[0].destination}` : '—'}
            </DetailRow>
            <DetailRow label="CNIC">{partner.cnic ?? '—'}</DetailRow>
            {partner.statusReason && <DetailRow label="Note from KSF">{partner.statusReason}</DetailRow>}
          </dl>
          <p className="t-xs t-dim mt-3">To change your territory or payout details, contact KSF Finance.</p>
        </Card>
        <div className="col" style={{ gap: 16 }}>
          {partner.code && partner.link && (
            <Card title="Your code and link">
              <div className="col" style={{ gap: 12 }}>
                <CopyField label="Referral code" value={partner.code} />
                <CopyField label="Referral link" value={partner.link} />
              </div>
            </Card>
          )}
          <Card title="Contact details" subtitle="KSF calls this number about your account.">
            <div className="col" style={{ gap: 12 }}>
              <div className="grid-2">
                <TextInput label="Mobile number" inputMode="tel" value={phone} error={errors.phone} onChange={(e) => setPhone(e.target.value)} />
                <TextInput label="City" value={city} error={errors.city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div><Button variant="primary" loading={busy} onClick={() => { void save(); }} disabled={phone === (partner.phone ?? '') && city === (partner.city ?? '')}>Save</Button></div>
            </div>
          </Card>
          <Card title="Sign-in and appearance" subtitle={user?.email}>
            <div className="share-buttons">
              <Button variant="outline" icon={<ShieldCheck size={16} />} onClick={() => navigate('/account?tab=security')}>Security centre</Button>
              <Button variant="outline" icon={<KeyRound size={16} />} onClick={() => navigate('/account?tab=security')}>Password and two-step sign-in</Button>
              <Button variant="outline" icon={<Palette size={16} />} onClick={() => navigate('/account')}>Appearance</Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
