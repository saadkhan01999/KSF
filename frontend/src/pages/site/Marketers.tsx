/* The public website's page for marketers: what the KSF marketing partner
   programme is, how a referral turns into a commission, and what a marketer's
   portal gives them. The rates, bonuses, hold and trial length are read from
   /api/v1/public/partner-programme, so the page always shows what the Super
   Admin set; the worked example uses the live plan prices. */

import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight, BadgeCheck, Banknote, BookOpen, CalendarClock, Check, ClipboardCheck, Gift, Link2, ListChecks, Megaphone,
  MessageSquare, Share2, ShieldCheck, Store, Trophy, UserPlus, Wallet
} from 'lucide-react';
import { SitePage, SiteCta } from '../../components/SiteChrome';
import { FloatingMedicines } from '../../components/MedicineMotion';
import { Alert, CardSkeleton } from '../../components/ui';
import { useParallax, useReveal, useViewMode } from '../../hooks/useParallax';
import { usePublicPlans } from '../../hooks/usePublicPlans';
import { api } from '../../services/api';
import { number, rupees } from '../../utils/format';

interface ProgrammeTier { key: string; name: string; from: number; to: number | null; rate: number }
interface Programme {
  tiers: ProgrammeTier[];
  bonuses: Array<{ conversions: number; amount_paisa: number }>;
  holdDays: number;
  trialDays: number;
}

const SIGN_UP = '/register?as=marketer';

const TOOLS = [
  { icon: <Link2 />, title: 'Your link, code and QR', body: 'A referral code of your own, a link that carries it, and a QR code and counter poster you can print. Tag each share with where it went, so you can see which places work.' },
  { icon: <ListChecks />, title: 'Leads and follow-ups', body: 'Keep the pharmacies you are talking to in one list, with their stage and your notes. The ones due a call today are waiting for you each morning.' },
  { icon: <Megaphone />, title: 'Campaigns', body: 'Name a campaign — an Eid offer, a market, a week of visits — and every registration through it is counted under that name.' },
  { icon: <Wallet />, title: 'Commission and wallet', body: 'Every referred pharmacy, its first payment and your commission, on hold or ready. Withdraw your available balance and keep a statement of each payout.' },
  { icon: <Trophy />, title: 'Targets and leaderboard', body: 'Your monthly target, the next bonus and how far away it is, and where you stand against other partners, who appear by first name and initial.' },
  { icon: <MessageSquare />, title: 'Ready-made messages', body: 'WhatsApp and e-mail introductions in English or Roman Urdu, written around what a pharmacy owner cares about: expiry, sales and stock.' }
];

export default function Marketers() {
  useViewMode('site');
  useReveal([]);
  const location = useLocation();
  const glow = useParallax<HTMLDivElement>({ speed: 0.24, max: 110 });
  const { plans } = usePublicPlans();
  const [programme, setProgramme] = useState<Programme | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.get<{ data: Programme }>('/public/partner-programme')
      .then((reply) => { if (current) { setProgramme(reply.data); setProblem(null); } })
      .catch((error: Error) => { if (current) setProblem(error.message); });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (!location.hash) return;
    const target = document.querySelector(location.hash);
    if (target) window.requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  }, [location.hash, programme]);

  const trialDays = programme?.trialDays ?? 15;
  const holdDays = programme?.holdDays ?? 14;
  const lowest = programme?.tiers[0] ?? null;
  const highest = programme ? programme.tiers[programme.tiers.length - 1] : null;

  /* The worked example: the first payment of each paid plan, at the lowest
     and the highest tier. */
  const examples = useMemo(() => (plans ?? [])
    .filter((plan) => plan.pricePaisa > 0 && (plan.period === 'month' || plan.period === 'year'))
    .sort((a, b) => a.pricePaisa - b.pricePaisa)
    .slice(0, 2), [plans]);
  const earn = (paisa: number, rate: number) => Math.round((paisa * rate) / 100);

  const steps = [
    { icon: <UserPlus size={17} />, title: 'Create a marketer account', body: 'Sign up with your name and e-mail, confirm the six-digit code we send, and choose Marketer as your account type.' },
    { icon: <ClipboardCheck size={17} />, title: 'Complete your profile and training', body: 'Your territory, CNIC and where you want to be paid, then three short questions on how the programme works. KSF reviews every profile; you get a notice and an e-mail once you are approved, with your own code.' },
    { icon: <Share2 size={17} />, title: 'Share your link or code', body: 'On WhatsApp, on a visit, on a poster at the counter. A pharmacy that registers with it is credited to you from that moment.' },
    { icon: <Store size={17} />, title: 'The pharmacy tries KSF free', body: `It gets ${trialDays} days of the full system, with nothing to pay. A trial earns nothing yet — you can see it in your portal and follow it up.` },
    { icon: <BadgeCheck size={17} />, title: 'It pays, and you earn', body: 'When its first subscription payment is verified, you earn your tier’s rate on it, after any discount. Renewals after that earn nothing.' },
    { icon: <Banknote size={17} />, title: 'Withdraw', body: `The commission is held ${holdDays} days in case of a refund, then it is yours. Request your available balance and KSF Finance transfers it to the bank account or mobile wallet you gave.` }
  ];

  const faq = [
    { q: 'Does it cost anything to join?', a: 'No. There is nothing to buy and nothing to pay, now or later. You need a CNIC and a bank account, Easypaisa or JazzCash account to be paid into.' },
    { q: 'Can I use my pharmacy’s KSF account?', a: 'No. Each account is either a pharmacy or a marketer, chosen once when it is created. Sign up as a marketer with a different e-mail address.' },
    { q: 'Which payments earn commission?', a: `Only the first verified paid subscription of a pharmacy that registered with your link or code, net of any discount. Trials and renewals do not earn; the monthly bonuses reward bringing in more.` },
    { q: 'How is my rate decided?', a: 'By how many of your pharmacies have made their first payment that month, at the moment a payment is verified. Your count starts again each month. KSF can also set a partner’s own rate.' },
    { q: 'When can I withdraw?', a: `Once the ${holdDays}-day hold has passed. You request your whole available balance, one request at a time; KSF Finance approves it, transfers it and records the transfer reference, which you can see on your payout statement.` },
    { q: 'What if a pharmacy is refunded?', a: 'If it is refunded before you are paid, that commission is cancelled. If it is refunded after, the amount is taken off your next withdrawal.' },
    { q: 'How do I know a pharmacy counted as mine?', a: 'Your portal lists every pharmacy that registered with your code, where it came from, whether it is on trial or paying, and the commission on it.' },
    { q: 'Can a rate change after I earn it?', a: 'No. A commission keeps the rate it was earned at. KSF can change the rates for the future; a change applies to payments verified after it.' }
  ];

  return (
    <SitePage>
      {/* -------------------------------- hero -------------------------------- */}
      <section className="page-hero">
        <div className="hero-bg" aria-hidden="true">
          <div className="hero-blob one" ref={glow} />
          <FloatingMedicines />
        </div>
        <div className="page-hero-inner">
          <span className="eyebrow">Marketing partner programme</span>
          <h1>Introduce pharmacies to KSF, and earn on their first payment</h1>
          <p className="lede">
            You know the pharmacies in your area. Show them a system that tracks their stock,
            expiry and sales, and when one you brought in pays for its first subscription, you
            earn a commission — tracked to the rupee in a portal of your own.
          </p>
          <div className="hero-cta">
            <Link to={SIGN_UP} className="btn btn-primary btn-lg btn-pill">
              Sign up as a marketer <ArrowRight size={16} />
            </Link>
            <a href="#how" className="btn btn-secondary btn-lg btn-pill">How it works</a>
          </div>
          <ul className="mk-hero-points">
            <li><Check size={15} aria-hidden="true" /> Free to join</li>
            <li><Check size={15} aria-hidden="true" /> {lowest && highest ? `${lowest.rate}% to ${highest.rate}% of the first payment` : 'A share of every first payment'}</li>
            <li><Check size={15} aria-hidden="true" /> Paid to your bank or mobile wallet</li>
          </ul>
        </div>
      </section>

      {/* ---------------------------- how it works ---------------------------- */}
      <section className="band" id="how" data-reveal>
        <div className="band-head">
          <span className="eyebrow">How it works</span>
          <h2>From your first share to your first payout</h2>
        </div>
        <ol className="lifecycle">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="lifecycle-step" aria-hidden="true">{index + 1}</span>
              <div>
                <h3><span aria-hidden="true">{step.icon}</span> {step.title}</h3>
                <p>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ----------------------------- commission ----------------------------- */}
      <section className="band band-tint" id="commission" data-reveal>
        <div className="band-head">
          <span className="eyebrow">Commission</span>
          <h2>Your rate rises with your month</h2>
          <p className="lede">
            The more of your pharmacies make their first payment in a month, the higher the rate on
            the next one. These are KSF’s current rates.
          </p>
        </div>

        {problem && <Alert tone="danger">The current rates could not be loaded: {problem}</Alert>}
        {!programme && !problem && <div className="mk-tiers"><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /></div>}

        {programme && (
          <>
            <div className="mk-tiers">
              {programme.tiers.map((tier) => (
                <article key={tier.key} className={`mk-tier is-${tier.key}`}>
                  <span className="mk-tier-name">{tier.name}</span>
                  <strong className="mk-tier-rate">{tier.rate}%</strong>
                  <span className="mk-tier-range">
                    {tier.to === null ? `${number(tier.from)} or more` : `${number(tier.from)}–${number(tier.to)}`} paid pharmacies in the month
                  </span>
                </article>
              ))}
            </div>

            <div className="mk-money">
              <article className="mk-panel">
                <h3><Gift size={18} aria-hidden="true" /> Monthly bonuses</h3>
                <p>On top of your commission: the highest milestone you reach in a month, added once that month and its hold have passed.</p>
                <ul className="mk-bonuses">
                  {programme.bonuses.map((bonus) => (
                    <li key={bonus.conversions}>
                      <span>{number(bonus.conversions)} paid pharmacies</span>
                      <strong>{rupees(bonus.amount_paisa)}</strong>
                    </li>
                  ))}
                </ul>
              </article>

              <article className="mk-panel">
                <h3><CalendarClock size={18} aria-hidden="true" /> A worked example</h3>
                {examples.length === 0 || !lowest || !highest ? (
                  <p>The commission is your tier’s rate on the pharmacy’s first subscription payment, after any discount.</p>
                ) : (
                  <ul className="mk-examples">
                    {examples.map((plan) => (
                      <li key={plan.id}>
                        <span>First payment for <strong>{plan.name}</strong>, <span className="mk-nowrap">{rupees(plan.pricePaisa)}</span></span>
                        <span className="mk-earn">
                          <strong>{rupees(earn(plan.pricePaisa, lowest.rate))}</strong> at {lowest.name}
                          <span aria-hidden="true"> · </span>
                          <strong>{rupees(earn(plan.pricePaisa, highest.rate))}</strong> at {highest.name}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mk-fineprint">
                  Held {holdDays} days, then available to withdraw. A discount the pharmacy received lowers the
                  amount the rate is taken from.
                </p>
              </article>
            </div>
          </>
        )}
      </section>

      {/* ------------------------------- portal ------------------------------- */}
      <section className="band" id="portal" data-reveal>
        <div className="band-head">
          <span className="eyebrow">Your partner portal</span>
          <h2>Everything you need to bring pharmacies in</h2>
          <p className="lede">
            Once you are approved you sign in to a workspace built for marketing — on a phone at a
            pharmacy as easily as on a laptop at home.
          </p>
        </div>
        <div className="pillars">
          {TOOLS.map((tool) => (
            <article key={tool.title} className="pillar">
              <span className="pillar-icon" aria-hidden="true">{tool.icon}</span>
              <h3>{tool.title}</h3>
              <p>{tool.body}</p>
            </article>
          ))}
        </div>
        <p className="mk-portal-note"><BookOpen size={15} aria-hidden="true" /> Training notes, brochures and banners from the KSF team appear in your portal as they are published.</p>
      </section>

      {/* -------------------------------- rules ------------------------------- */}
      <section className="band band-accent" id="rules" data-reveal>
        <div className="band-head">
          <span className="eyebrow">The rules</span>
          <h2>Fair to pharmacies, fair to you</h2>
        </div>
        <div className="privacy-columns">
          <div>
            <h3>What counts</h3>
            <ul className="tick-list">
              <li><Check size={15} aria-hidden="true" /> A pharmacy that registers with your link or code</li>
              <li><Check size={15} aria-hidden="true" /> Its first verified paid subscription, after any discount</li>
              <li><Check size={15} aria-hidden="true" /> Where each registration came from and the campaign it belonged to</li>
              <li><Check size={15} aria-hidden="true" /> Your rate at the moment the payment is verified, kept for good</li>
            </ul>
          </div>
          <div>
            <h3>What does not</h3>
            <ul className="cross-list">
              <li>Free trials and renewals</li>
              <li>A pharmacy that registered without your code</li>
              <li>A refunded payment — cancelled, or taken off your next withdrawal</li>
              <li>Misleading a pharmacy: KSF can hold payouts while it checks, and suspend an account</li>
            </ul>
          </div>
        </div>
        <p className="mk-rules-note">
          <ShieldCheck size={16} aria-hidden="true" /> A new pharmacy whose phone number is already on KSF is
          checked by KSF, and payouts wait until the check is closed.
        </p>
      </section>

      {/* --------------------------------- FAQ -------------------------------- */}
      <section className="band" id="faq" data-reveal>
        <div className="band-head">
          <span className="eyebrow">Questions</span>
          <h2>What marketers ask</h2>
        </div>
        <div className="faq-grid is-wide">
          {faq.map((item) => (
            <details key={item.q} className="faq-item">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
        <div className="band-actions">
          <Link to={SIGN_UP} className="btn btn-primary btn-pill">
            Sign up as a marketer <ArrowRight size={15} />
          </Link>
          <Link to="/pricing" className="btn btn-outline btn-pill">See what pharmacies pay</Link>
        </div>
      </section>

      <SiteCta
        title="Start referring pharmacies"
        body="Create a marketer account, complete your profile and the short training, and start sharing your code as soon as KSF approves you."
        primary="Sign up as a marketer"
        to={SIGN_UP}
        note="Free to join. KSF approves every marketer before their code goes live."
      />
    </SitePage>
  );
}
