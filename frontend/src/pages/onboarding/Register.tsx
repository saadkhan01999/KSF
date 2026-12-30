/* ==========================================================================
   Creating an account — three steps.
   --------------------------------------------------------------------------
   This asks for four things — your name, your e-mail, a password — then the
   six digits that prove the address is yours, then the kind of account
   (2.12.0): a pharmacy owner's, or a marketing partner's. The account exists
   the moment the kind is chosen. A pharmacy owner goes on to the setup
   checklist at /setup; a marketer goes on to their partner profile, which
   KSF reviews before their referral code works.

   A link from a marketing partner (?ref=KSF-ALI27&src=whatsapp&utm_campaign=
   eid) credits the new pharmacy to that partner, with where it came from.

   The password is hashed on the server the moment it is
   chosen and the draft never holds it, and closing this tab half way through
   costs nothing — /register/state re-opens it at the step you reached.
   ========================================================================== */

import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Gift, LayoutGrid, Mail, MailCheck, Megaphone, RefreshCw, ShieldCheck, Store, UserCheck, UserPlus } from 'lucide-react';
import {
  AuthScreen, AuthCard, AuthBack, TrustRow, ThemeToggle
} from '../../components/auth-ui';
import type { AuthPoint } from '../../components/auth-ui';
import { PasswordField, OtpInput, StatusNote, Stepper } from '../../components/account-ui';
import { Button, TextInput, Alert, PageLoader } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import { api, ApiError } from '../../services/api';
import { rupees } from '../../utils/format';
import { useViewMode } from '../../hooks/useParallax';
import { BRAND } from '../../brand';
import type { RegistrationState, ReferralCheck } from '../../types';

const POINTS: AuthPoint[] = [
  {
    icon: <UserPlus />,
    title: 'Four fields, then you are in',
    body: 'Your name, an e-mail address and a password. The pharmacy details can wait until you are inside.'
  },
  {
    icon: <Mail />,
    title: 'One code, once',
    body: 'A six-digit code proves the address is yours. It expires in ten minutes and cannot be reused.'
  },
  {
    icon: <Gift />,
    title: 'Fifteen days free, everything included',
    body: 'No card is asked for. Complete access, every feature, unlimited data — then choose Pro or Diamond Annual.'
  }
];

/* The left panel once the address is confirmed. */
const TYPE_POINTS: AuthPoint[] = [
  { icon: <MailCheck />, title: 'E-mail confirmed', body: 'Your details are saved. There’s no need to enter them again.' },
  { icon: <LayoutGrid />, title: 'Your own dashboard', body: 'See the tools and tasks that match your account type.' },
  { icon: <UserCheck />, title: 'Choose once', body: 'Next time you sign in, you’ll go straight to your workspace.' }
];

/* "e‑mail" and "Six‑digit" use a non-breaking hyphen (U+2011), so a narrow
   screen wraps between words rather than inside them. */
const STEPS = [
  { key: 'details', label: 'Your details', hint: 'Name, e‑mail, password' },
  { key: 'verify', label: 'Confirm e‑mail', hint: 'Six‑digit code' },
  { key: 'type', label: 'Account type', hint: 'Owner or marketer' }
];

type AccountType = 'pharmacy' | 'marketer';

const ACCOUNT_TYPES: Array<{ key: AccountType; label: string; body: string; icon: React.ReactNode }> = [
  { key: 'pharmacy', label: 'Pharmacy Owner', body: 'Manage my pharmacy’s stock, sales, staff and subscription.', icon: <Store /> },
  { key: 'marketer', label: 'Marketer', body: 'Refer pharmacies to KSF, track registrations and earn commission on paid subscriptions.', icon: <Megaphone /> }
];

interface Created {
  accountType?: AccountType;
  pharmacyName: string;
  subscriptionId: string;
  planName: string;
  trial: { daysLeft: number; expiresAt: string } | null;
}

export default function Register() {
  useViewMode('site');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { adoptSession, ok, fail } = useApp();
  const [session, setSession] = useState<Parameters<typeof adoptSession>[0] | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'details' | 'verify' | 'type' | 'done'>('details');
  /* Arriving from the website's page for marketers (?as=marketer) chooses
     Marketer on the last step already; it is still the person's to confirm. */
  const [accountType, setAccountType] = useState<AccountType | null>(() => (params.get('as') === 'marketer' ? 'marketer' : null));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<RegistrationState | null>(null);

  const [you, setYou] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  /* Only sent while the server runs with SHOW_SIGNUP_CODE for testing. */
  const [testCode, setTestCode] = useState<string | null>(null);
  const [referral, setReferral] = useState<ReferralCheck | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  const linkCode = params.get('ref') ?? '';
  /* A code typed by hand, when nobody sent a link. */
  const [typedCode, setTypedCode] = useState('');
  /* Where a partner's link was shared, and the campaign it belongs to. */
  const source = linkCode ? (params.get('src') ?? params.get('utm_source') ?? 'link') : 'manual';
  const campaign = params.get('utm_campaign') ?? params.get('campaign') ?? undefined;

  /* ------------------------------------------------------------ resume -- */
  useEffect(() => {
    let live = true;
    api.get<{ data: RegistrationState }>('/register/state')
      .then((reply) => {
        if (!live) return;
        setDraft(reply.data);
        if (reply.data.started) {
          setYou((current) => ({
            ...current,
            firstName: reply.data.firstName ?? '',
            lastName: reply.data.lastName ?? ''
          }));
          setStep(reply.data.emailVerified ? 'type' : 'verify');
        }
      })
      .catch((problem) => { if (live) fail(problem, 'The sign-up page could not be prepared.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [fail]);

  /* A referral link should say who referred you before you type anything. */
  const checkCode = useCallback((value: string) => {
    if (!value.trim()) { setReferral(null); return () => undefined; }
    let live = true;
    api.get<ReferralCheck>(`/public/referral/${encodeURIComponent(value.trim())}`)
      .then((reply) => { if (live) setReferral(reply); })
      .catch(() => { if (live) setReferral({ valid: false, reason: 'That referral code could not be checked.' }); });
    return () => { live = false; };
  }, []);
  useEffect(() => (linkCode ? checkCode(linkCode) : undefined), [linkCode, checkCode]);

  const send = useCallback(async <T,>(path: string, body: unknown): Promise<T | null> => {
    setBusy(true);
    setErrors({});
    setNotice(null);
    try {
      return await api.post<T>(path, body);
    } catch (problem) {
      if (problem instanceof ApiError) {
        if (problem.field) setErrors({ [problem.field]: problem.message });
        else setNotice(problem.message);
      } else {
        fail(problem);
      }
      return null;
    } finally {
      setBusy(false);
    }
  }, [fail]);

  /* ------------------------------------------------------------- steps -- */

  const startSignUp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (you.password !== confirm) {
      setErrors({ confirm: 'The two passwords do not match.' });
      return;
    }
    const reply = await send<{ data: { email: string; testCode?: string } }>('/register/start', {
      ...you,
      referralCode: referral?.valid ? referral.code : undefined,
      ...(referral?.valid && referral.kind === 'partner' ? { source, campaign } : {})
    });
    if (!reply) return;
    setTestCode(reply.data.testCode ?? null);
    setNotice(`We have sent a six-digit code to ${reply.data.email}. It expires in ten minutes.`);
    setStep('verify');
    void api.get<{ data: RegistrationState }>('/register/state').then((r) => setDraft(r.data));
  };

  /* The code proves the address; the account itself waits for step 3. */
  const verify = async (value: string) => {
    const reply = await send<{ data: RegistrationState; message?: string }>('/register/verify-email', { code: value });
    if (!reply) { setCode(''); return; }
    setDraft(reply.data);
    setTestCode(null);
    setNotice(null);
    setStep('type');
  };

  const chooseType = async () => {
    if (!accountType) return;
    const reply = await send<{ data: Created } & Parameters<typeof adoptSession>[0]>('/register/account-type', { accountType });
    if (!reply) return;
    setCreated(reply.data);
    setSession({ user: reply.user, accessToken: reply.accessToken, subscription: reply.subscription });
    setStep('done');
    ok(accountType === 'marketer' ? 'Your partner account is ready' : 'Your account is ready');
  };

  const resend = async () => {
    const reply = await send<{ message?: string; testCode?: string }>('/register/resend', {});
    if (!reply) return;
    setCode('');
    setTestCode(reply.testCode ?? null);
    setNotice(reply.message ?? 'A new code is on its way.');
  };

  /* The account was signed in the moment the code was accepted; this hands
     the session to the app and opens the setup checklist. */
  const enterWorkspace = async () => {
    if (session) await adoptSession(session);
    navigate(created?.accountType === 'marketer' ? '/partner' : '/setup', { replace: true });
  };

  /* ------------------------------------------------------------ render -- */

  if (loading) return <PageLoader message="Preparing your sign-up…" />;

  return (
    <AuthScreen
      points={step === 'type' || step === 'done' ? TYPE_POINTS : POINTS}
      headline={step === 'type' ? <>One last step to your dashboard.</> : step === 'done' ? <>Welcome to {BRAND.name}.</> : <>Start running your pharmacy on {BRAND.name}</>}
      lede={step === 'type'
        ? `Choose how you’ll use ${BRAND.name} so we can set up the right workspace for you.`
        : step === 'done' ? 'Your account type is confirmed.'
          : "Creating an account takes about a minute. The pharmacy's details, your staff and your stock can all be added afterwards."}
    >
      <div className="auth-top-row">
        <AuthBack />
        <ThemeToggle />
      </div>

      {/* Two steps is few enough that a stepper could be decoration. It is
          here because the second one is a code from an e-mail: people need to
          know before they start that they will have to go and fetch it. */}
      {step !== 'done' && <Stepper steps={STEPS} current={STEPS.findIndex((entry) => entry.key === step)} />}

      {referral?.valid && referral.kind === 'partner' && (step === 'details' || step === 'verify') && (
        <StatusNote tone="ok" icon={<Gift size={17} />} title={`${referral.partnerName ?? 'A KSF partner'} invited you`}>
          Your pharmacy starts with {referral.trialDays ?? 15} days of the full system, free. No card is needed, and
          nothing is charged when the trial ends.
        </StatusNote>
      )}
      {referral?.valid && referral.kind !== 'partner' && (step === 'details' || step === 'verify') && (
        <StatusNote tone="ok" icon={<Gift size={17} />} title={`${referral.pharmacyName} referred you`}>
          You start with {referral.trialDays} days of the full system, free, like everyone
          {referral.prices?.[0]
            ? <> — and then pay the referral price: <strong>{rupees(referral.prices[0].pricePaisa)} a month on {referral.prices[0].name}</strong> instead of {rupees(referral.prices[0].listPricePaisa)}</>
            : null}.
          No card is needed, and nothing is charged when the trial ends.
        </StatusNote>
      )}
      {referral && !referral.valid && step === 'details' && (
        <StatusNote tone="warn" title="That referral code did not work">
          {referral.reason} You can still create your account — it starts on the 15-day free
          trial, and a code can be entered later under Settings › Billing.
        </StatusNote>
      )}

      {notice && <Alert tone="info">{notice}</Alert>}

      {/* ------------------------------ details ------------------------- */}
      {step === 'details' && (
        <>
          <AuthCard
            title="Create your account"
            subtitle="Four things now. Everything about the pharmacy itself comes later, inside the application."
          >
            <form className="auth-form" onSubmit={startSignUp} noValidate>
              <div className="grid-2">
                <TextInput
                  label="First name" required autoFocus autoComplete="given-name"
                  value={you.firstName} error={errors.firstName}
                  onChange={(e) => setYou({ ...you, firstName: e.target.value })}
                />
                <TextInput
                  label="Last name" required autoComplete="family-name"
                  value={you.lastName} error={errors.lastName}
                  onChange={(e) => setYou({ ...you, lastName: e.target.value })}
                />
              </div>

              <TextInput
                label="E-mail address" type="email" required autoComplete="email"
                placeholder="you@yourpharmacy.pk"
                hint="This is how you will sign in, and where security notices go."
                value={you.email} error={errors.email}
                onChange={(e) => setYou({ ...you, email: e.target.value })}
              />

              <PasswordField
                label="Password" required autoComplete="new-password"
                value={you.password} error={errors.password}
                onChange={(value) => setYou({ ...you, password: value })}
              />
              <PasswordField
                label="Type it again" required showRules={false} autoComplete="new-password"
                value={confirm} error={errors.confirm}
                onChange={setConfirm}
              />

              {!linkCode && (
                <TextInput
                  label="Referral or partner code (optional)" autoComplete="off" placeholder="KSF-ALI27 or KHAN-239"
                  hint={referral?.valid
                    ? (referral.kind === 'partner' ? `KSF partner ${referral.partnerName ?? ''}`.trim() : `Referred by ${referral.pharmacyName ?? 'a KSF pharmacy'}`)
                    : 'Did a pharmacy or a KSF partner give you a code? Type it here.'}
                  error={typedCode && referral && !referral.valid ? referral.reason ?? 'That code is not recognised.' : undefined}
                  value={typedCode}
                  onChange={(e) => { setTypedCode(e.target.value.toUpperCase()); if (!e.target.value) setReferral(null); }}
                  onBlur={() => { checkCode(typedCode); }}
                />
              )}

              <Button
                type="submit" variant="primary" size="lg" block loading={busy}
                iconRight={<ArrowRight size={16} />}
                disabled={!you.firstName || !you.lastName || !you.email || !you.password || !confirm}
              >
                Create my account
              </Button>
            </form>

            <TrustRow />
          </AuthCard>

          <p className="auth-alt">
            Already have an account? <Link to="/login">Sign in instead</Link>
          </p>
          <p className="auth-legal">
            By creating an account you agree that this pharmacy's records are stored on this
            installation, that you can export or delete them at any time, and that sensitive
            actions are written to an audit trail.
          </p>
        </>
      )}

      {/* ------------------------------ verify -------------------------- */}
      {step === 'verify' && (
        <AuthCard
          icon={<Mail size={22} />}
          title="Check your e-mail"
          subtitle={<>We sent a six-digit code to <strong>{draft?.email ?? 'your address'}</strong>. It expires in ten minutes and can only be used once.</>}
        >
          <OtpInput
            value={code}
            onChange={setCode}
            error={errors.code}
            disabled={busy}
            onComplete={(value) => { void verify(value); }}
          />

          <Button
            variant="primary" size="lg" block loading={busy} disabled={code.length !== 6}
            onClick={() => { void verify(code); }}
          >
            Confirm my e-mail
          </Button>

          {testCode && (
            <StatusNote tone="warn" title="Testing mode: your code is">
              <strong className="signup-test-code">{testCode}</strong>
              Type it in above. The e-mail address is not checked while the server shows codes on screen.
            </StatusNote>
          )}

          <Button variant="ghost" block onClick={() => { void resend(); }} disabled={busy} icon={<RefreshCw size={15} />}>
            Send the code again
          </Button>

          {draft?.pending && (
            <p className="auth-alt">{draft.pending.attemptsLeft} attempt(s) left on this code.</p>
          )}
          <p className="auth-alt">
            Wrong address?{' '}
            <button type="button" className="link-button" onClick={() => { setStep('details'); setCode(''); setTestCode(null); }}>
              Go back and change it
            </button>
          </p>
        </AuthCard>
      )}

      {/* --------------------------- account type ----------------------- */}
      {step === 'type' && (
        <AuthCard title="Choose your account type" subtitle="Which option describes what you want to do?">
          <div className="account-types" role="radiogroup" aria-label="Account type">
            {ACCOUNT_TYPES.map((option) => (
              <button
                key={option.key} type="button" role="radio" aria-checked={accountType === option.key}
                className={`account-type ${accountType === option.key ? 'is-on' : ''}`}
                onClick={() => setAccountType(option.key)}
              >
                <span className="account-type-icon" aria-hidden="true">{option.icon}</span>
                <span className="account-type-text">
                  <strong>{option.label}</strong>
                  <span>{option.body}</span>
                </span>
                <span className="account-type-radio" aria-hidden="true" />
              </button>
            ))}
          </div>
          {errors.accountType && <Alert tone="danger">{errors.accountType}</Alert>}
          <p className="account-type-note"><ShieldCheck size={16} aria-hidden="true" /> You can choose one account type. Once confirmed, it can’t be changed here.</p>
          <Button
            variant="primary" size="lg" block loading={busy} disabled={!accountType}
            iconRight={<ArrowRight size={16} />} onClick={() => { void chooseType(); }}
          >
            {accountType ? `Continue as ${accountType === 'marketer' ? 'Marketer' : 'Pharmacy Owner'}` : 'Continue'}
          </Button>
        </AuthCard>
      )}

      {/* --------------------------- marketer done ---------------------- */}
      {step === 'done' && created?.accountType === 'marketer' && (
        <AuthCard
          icon={<UserCheck size={22} />}
          iconTone="ok"
          title="Complete your marketer profile"
          subtitle="Next, add your contact details and territory for review. Once approved, you can access your referral dashboard."
        >
          <p className="auth-note">
            You are signed in already. KSF reads your profile and tells you by e-mail; your own referral code is issued on approval.
          </p>
          <Button variant="primary" size="lg" block onClick={() => { void enterWorkspace(); }} iconRight={<ArrowRight size={16} />}>
            Complete my profile
          </Button>
        </AuthCard>
      )}

      {/* ------------------------------- done --------------------------- */}
      {step === 'done' && created && created.accountType !== 'marketer' && (
        <AuthCard
          icon={<Gift size={22} />}
          iconTone="ok"
          title="Your account is ready"
          subtitle={<>You are signed in already. Your subscription reference is <code>{created.subscriptionId}</code> — quote it if you ever telephone about a payment.</>}
        >
          {created.trial && (
            <StatusNote tone="ok" icon={<Gift size={17} />} title="Your free trial is running">
              {created.trial.daysLeft} days of the full system — every feature, unlimited data — until{' '}
              {new Date(created.trial.expiresAt).toLocaleDateString('en-PK', { day: 'numeric', month: 'long', year: 'numeric' })}.
              Choose Pro or Diamond Annual under Subscription plans whenever you are ready; every
              record stays exactly where it is.
            </StatusNote>
          )}

          <p className="auth-note">
            Your pharmacy is called <strong>{created.pharmacyName}</strong> for now, on the{' '}
            {created.planName} plan. The next screen asks for its real name, where it is, and
            your licence details — none of which you have to finish today.
          </p>

          <Button variant="primary" size="lg" block onClick={() => { void enterWorkspace(); }} iconRight={<ArrowRight size={16} />}>
            Finish setting up
          </Button>
        </AuthCard>
      )}
    </AuthScreen>
  );
}
