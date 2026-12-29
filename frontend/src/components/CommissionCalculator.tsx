/* The commission calculator in the top bar (2.12.0).

   What a partner earns on a pharmacy's first payment: the tier their paid
   conversions this month put them in (or their own rate), the commission,
   when it is released after the hold, and the monthly bonus that many
   conversions would earn. A partner sees their own rate and count; the
   marketing and finance desks pick any count and any own rate, from the
   policy as saved. Nothing here writes anything. */

import { useEffect, useState } from 'react';
import { Coins } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePartner } from '../context/PartnerContext';
import { api } from '../services/api';
import { Menu, TextInput } from './ui';
import { date, number, rupees, toPaisa } from '../utils/format';
import type { PolicyView } from '../types/partner';

export function CommissionCalculatorMenu() {
  return (
    <Menu
      panel
      label="Commission calculator"
      trigger={({ toggle, props }) => (
        <button className="icon-btn" onClick={toggle} aria-label="Commission calculator" title="Commission calculator" {...props}>
          <Coins />
        </button>
      )}
    >
      {() => <CommissionPanel />}
    </Menu>
  );
}

function CommissionPanel() {
  const { isMarketer } = useApp();
  const { me } = usePartner();
  const [policy, setPolicy] = useState<PolicyView | null>(isMarketer ? me?.policy ?? null : null);
  const [problem, setProblem] = useState<string | null>(null);
  const [payment, setPayment] = useState('1500');
  const [nth, setNth] = useState(String(isMarketer ? (me?.stats.conversions ?? 0) + 1 : 1));
  const [own, setOwn] = useState(isMarketer ? String(me?.data.rateOverride ?? 0) : '0');

  useEffect(() => {
    if (isMarketer) return;
    let live = true;
    api.get<{ data: PolicyView }>('/platform/marketing/policy')
      .then((reply) => { if (live) setPolicy(reply.data); })
      .catch(() => { if (live) setProblem('The commission policy could not be loaded.'); });
    return () => { live = false; };
  }, [isMarketer]);

  if (!policy) return <div className="cc-panel"><p className="t-sm t-dim">{problem ?? 'Loading the commission policy…'}</p></div>;

  const count = Math.max(1, Math.floor(Number(nth) || 1));
  const override = Math.max(0, Number(own) || 0);
  const tiers = [...policy.tiers].sort((a, b) => a.from - b.from);
  const tier = tiers.filter((row) => count >= row.from).pop() ?? tiers[0];
  const rate = override > 0 ? override : tier.rate;
  const paisa = toPaisa(payment);
  const commission = Math.max(0, Math.round((paisa * rate) / 100));
  const bonus = policy.bonuses.filter((row) => count >= row.conversions).reduce((best, row) => Math.max(best, row.amount_paisa), 0);
  const release = new Date(Date.now() + policy.holdDays * 86_400_000).toISOString();

  return (
    <div className="cc-panel">
      <div className="panel-head" style={{ padding: 0, border: 0 }}>
        <h3>Commission calculator</h3>
        <span className="t-xs t-dim">First payment only</span>
      </div>
      <div className="cc-fields">
        <TextInput label="First subscription payment" prefix="Rs" inputMode="decimal" value={payment} onChange={(e) => setPayment(e.target.value.replace(/[^\d.]/g, ''))} />
        <TextInput
          label={isMarketer ? 'Which paid conversion this month' : 'Paid conversions this month, with this one'}
          inputMode="numeric" value={nth} onChange={(e) => setNth(e.target.value.replace(/\D/g, '').slice(0, 4))}
          hint={isMarketer ? `You have ${number(me?.stats.conversions ?? 0)} so far.` : undefined}
        />
        {!isMarketer && (
          <TextInput label="Partner’s own rate" suffix="%" inputMode="decimal" hint="0 uses the tiers." value={own} onChange={(e) => setOwn(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} />
        )}
      </div>
      <dl className="cc-result">
        <div><dt>Rate</dt><dd>{rate}% <span className="t-dim">· {override > 0 ? 'Own rate' : tier.name}</span></dd></div>
        <div className="is-main"><dt>Commission</dt><dd>{rupees(commission)}</dd></div>
        <div><dt>Released after the hold</dt><dd>{date(release)}</dd></div>
        <div><dt>Monthly bonus at {number(count)}</dt><dd>{bonus ? rupees(bonus) : '—'}</dd></div>
      </dl>
    </div>
  );
}
