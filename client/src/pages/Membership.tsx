import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, CheckCircle2, Mail, LockKeyhole } from 'lucide-react';
import { api, cache, dinars, useAction, useData } from '../lib';
import { Brand, Data, Empty, Field, Msg, Pager } from '../ui';
import { date, period, rate, type Membership, type Offer, type Charge } from '../membership';
import { profileInput, socials, splitLinks, username } from '../design';
import { Gate, Head, SignOut } from './Studio';
const steps = ['Account', 'Verify email', 'Profile', 'Plan', 'Checkout', 'Ready'];
function Verify({ email, refresh }: { email: string; refresh: () => void }) {
  const send = useAction(() => api('/auth/resend', 'POST'));
  return (
    <div className="stack">
      <Mail />
      <h1>Check your inbox.</h1>
      <p>
        We sent a verification link to <strong>{email}</strong>. Open it to continue setting up your
        studio.
      </p>
      <div className="actions">
        <button onClick={refresh}>I’ve verified my email</button>
        <button
          className="secondary"
          onClick={() => send.mutate(undefined)}
          disabled={send.isPending || send.isSuccess}
        >
          Resend verification
        </button>
      </div>
      <Msg
        error={send.error}
        ok={send.isSuccess ? 'A new verification email is on its way.' : undefined}
      />
    </div>
  );
}
function ProfileStep({ m, done }: { m: Membership; done: () => void }) {
  const p = m.profile;
  const [accountName, setAccountName] = useState(m.fullName ?? '');
  const [name, setName] = useState(p?.name ?? ''),
    [display, setDisplay] = useState(p?.displayName ?? m.fullName ?? ''),
    [handle, setHandle] = useState(p?.username ?? ''),
    [bio, setBio] = useState(p?.bio ?? ''),
    [links, setLinks] = useState(p?.socials.join('\n') ?? ''),
    [avatar, setAvatar] = useState(p?.avatarId ?? null),
    [lookup, setLookup] = useState(''),
    [review, setReview] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLookup(handle), 300);
    return () => clearTimeout(t);
  }, [handle]);
  const avail = useQuery({
    queryKey: ['handle', lookup],
    enabled: username.safeParse(lookup).success,
    queryFn: () =>
      api<{ available: boolean }>('/onboarding/username?username=' + encodeURIComponent(lookup)),
  });
  const upload = useMutation({
    mutationFn: async (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return api<{ id: string }>('/onboarding/images', 'POST', fd);
    },
    onSuccess: (r) => setAvatar(r.id),
  });
  const fields = {
    username: handle,
    displayName: display,
    bio,
    socials: splitLinks(links),
    name: name || display,
    avatarId: avatar,
    theme: p?.theme ?? 'INK',
    layout: p?.layout ?? 'GRID',
  };
  const invalidLinks = !socials.safeParse(fields.socials).success;
  const save = useAction(async () => {
    await api('/onboarding/profile', 'PATCH', {
      ...profileInput.parse(fields),
      ...(!m.fullName ? { fullName: accountName } : {}),
    });
  }, done);
  return (
    <>
      <h1>{review ? 'Review your profile.' : 'Meet your audience.'}</h1>
      <p>
        {review
          ? 'This is how you’ll introduce your studio. Nothing is public yet.'
          : 'Choose the name and link people will use to find your work.'}
      </p>
      {review ? (
        <div className="stack">
          <div className="profile-proof">
            {avatar && <img src={'/api/onboarding/images/' + avatar} alt="Your profile" />}
            <small>YOUR STOREFRONT</small>
            <h2>{fields.name}</h2>
            <strong>{display}</strong>
            <p>{bio}</p>
            <code>
              {location.host}/{handle}
            </code>
            {fields.socials.map((url) => (
              <p key={url}>{url}</p>
            ))}
          </div>
          <Msg error={save.error} />
          <div className="actions">
            <button className="secondary" disabled={save.isPending} onClick={() => setReview(false)}>
              Back to profile
            </button>
            <button disabled={save.isPending} onClick={() => save.mutate(undefined)}>
              {save.isPending ? 'Saving…' : 'Continue to plans'}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalidLinks && avail.data?.available && lookup === handle) setReview(true);
          }}
        >
          {!m.fullName && (
            <Field label="Full name" hint="Private account name; your display name below is public.">
              <input
                autoComplete="name"
                required
                minLength={2}
                maxLength={100}
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
              />
            </Field>
          )}
          <Field label="Display name">
            <input
              required
              minLength={2}
              maxLength={80}
              value={display}
              onChange={(e) => setDisplay(e.target.value)}
            />
          </Field>
          <Field
            label="Username"
            hint={
              handle ? `${location.origin}/${handle}` : '3–32 lowercase letters, numbers or hyphens.'
            }
          >
            <input
              required
              maxLength={32}
              value={handle}
              onChange={(e) => setHandle(e.target.value.toLowerCase())}
            />
          </Field>
          {handle && (
            <small aria-live="polite">
              {!username.safeParse(handle).success
                ? 'Choose a valid, non-reserved username.'
                : avail.error
                  ? 'Could not check availability.'
                  : lookup !== handle || avail.isFetching
                    ? 'Checking availability…'
                    : avail.data?.available
                      ? 'Username available.'
                      : 'Username already taken.'}
            </small>
          )}
          {avail.error && (
            <button type="button" className="secondary" onClick={() => avail.refetch()}>
              Retry availability check
            </button>
          )}
          <Field label="Store name" hint="Optional. Defaults to your display name.">
            <input
              value={name}
              minLength={2}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Short bio">
            <textarea maxLength={500} value={bio} onChange={(e) => setBio(e.target.value)} />
          </Field>
          <Field label="Profile image" hint="Optional · JPEG, PNG or WebP">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={upload.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload.mutate(f);
              }}
            />
          </Field>
          {avatar && (
            <img className="avatar" src={'/api/onboarding/images/' + avatar} alt="Selected profile" />
          )}
          <Msg error={upload.error} />
          <Field label="Social links" hint="Optional. Up to five complete HTTPS URLs, one per line.">
            <textarea
              value={links}
              onChange={(e) => setLinks(e.target.value)}
              aria-invalid={invalidLinks}
            />
          </Field>
          {invalidLinks && (
            <p role="alert">Add up to five HTTPS links, one per line, or leave this empty.</p>
          )}
          <button
            disabled={upload.isPending || invalidLinks || !avail.data?.available || lookup !== handle}
          >
            {upload.isPending ? 'Uploading image…' : 'Review profile'}
          </button>
        </form>
      )}
    </>
  );
}
function PlanStep({ m, done }: { m: Membership; done: () => void }) {
  const q = useData<Offer[]>('/onboarding/plans'),
    [selected, set] = useState<string | null>(m.subscription?.plan?.id ?? null),
    nav = useNavigate();
  const choose = useAction(() => api('/onboarding/plan', 'POST', { planId: selected }), done);
  return (
    <>
      <h1>Choose your plan.</h1>
      <p>
        Select a membership for your studio. No automatic trial, saved card or charge today by choosing
        a plan.
      </p>
      <Data q={q}>
        {(plans) => {
          const p = plans.find((p) => p.id === selected);
          return plans.length ? (
            <div className="stack">
              <fieldset className="plan-options">
                <legend>Available memberships</legend>
                {plans.map((plan) => (
                  <label key={plan.id} className={'offer ' + (p?.id === plan.id ? 'chosen' : '')}>
                    <input
                      type="radio"
                      name="plan"
                      value={plan.id}
                      checked={selected === plan.id}
                      onChange={() => set(plan.id)}
                    />
                    <span>
                      <strong>{plan.name}</strong>
                      <b>
                        {dinars(plan.amount)} TND <small>/ {period(plan)}</small>
                      </b>
                      {rate(plan) && <small>{rate(plan)}</small>}
                      <ul>
                        {plan.features.map((f, i) => (
                          <li key={i}>
                            <Check size={14} />
                            {f}
                          </li>
                        ))}
                      </ul>
                      <span>{plan.conditions}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {p && (
                <p>
                  Selected: <strong>{p.name}</strong> · {dinars(p.amount)} TND per {period(p)}
                </p>
              )}
              <Msg error={choose.error} />
              <div className="actions">
                {!m.profileLocked && (
                  <button className="secondary" onClick={() => nav('/onboarding/profile')}>
                    Back to profile
                  </button>
                )}
                <button disabled={!p || choose.isPending} onClick={() => choose.mutate(undefined)}>
                  {choose.isPending ? 'Saving…' : 'Confirm plan'}
                </button>
              </div>
            </div>
          ) : (
            <div className="stack">
              <Empty>
                No plans are available yet. Your profile is saved. Come back when STELLO opens
                memberships.
              </Empty>
              <button className="secondary" onClick={() => q.refetch()}>
                Check for plans
              </button>
              {!m.profileLocked && <Link to="/onboarding/profile">Back to profile</Link>}
            </div>
          );
        }}
      </Data>
    </>
  );
}
function CheckoutStep({ m, refresh }: { m: Membership; refresh: () => void }) {
  const sub = m.subscription!,
    p = sub.plan!,
    pending = sub.status === 'PENDING_PAYMENT',
    failed = sub.status === 'PAYMENT_FAILED',
    held = sub.heldPaymentId,
    canResume = pending && sub.payments[0]?.status === 'PENDING';
  const [terms, setTerms] = useState(false);
  const pay = useMutation({
    mutationFn: async () => {
      const r = await api<{ checkoutUrl: string | null }>(
        '/subscription/' + (failed ? 'retry' : 'checkout'),
        'POST',
        { planId: p.id, acceptTerms: terms || pending },
      );
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else refresh();
    },
  });
  return (
    <div className="stack">
      <LockKeyhole />
      <h1>
        {held
          ? 'Your payment needs review.'
          : pending
            ? 'Awaiting verification.'
            : failed
              ? 'Payment wasn’t completed.'
              : sub.completedAt
                ? 'Renew your studio.'
                : 'Activate your studio.'}
      </h1>
      <p>
        {pending
          ? 'Do not pay a second time. This page updates when the provider confirms your payment.'
          : 'This payment is for your STELLO membership, not a purchase from a creator.'}
      </p>
      <div className="invoice">
        <small>MEMBERSHIP SUMMARY</small>
        <h2>{p.name}</h2>
        <p>
          {dinars(p.amount)} TND / {period(p)}
        </p>
        <p>{p.conditions}</p>
        <div className="between">
          <span>Total for one {period(p)}</span>
          <strong>{dinars(p.amount)} TND</strong>
        </div>
      </div>
      {held ? (
        <p role="alert">Contact STELLO support with payment ID {held}. Do not start a new checkout.</p>
      ) : !m.checkout.available ? (
        <div className="message">
          <strong>Subscription checkout isn’t open yet.</strong>
          <p>
            {pending
              ? 'Do not pay again. Contact STELLO support to verify the existing attempt.'
              : 'No new payment has been initiated. Your plan selection is saved. iPay payment methods will appear here once approved.'}
          </p>
        </div>
      ) : (
        <>
          <p>
            Hosted payment methods: {m.checkout.methods.join(', ')}. STELLO never receives your card
            details.
          </p>
          {!pending && (
            <label className="check">
              <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />I
              accept the plan conditions above for one paid period. No automatic renewal.
            </label>
          )}
          {(!pending || canResume) && (
            <button
              disabled={pay.isPending || (!terms && !pending) || (!p.available && !pending)}
              onClick={() => pay.mutate()}
            >
              {pay.isPending
                ? 'Opening checkout…'
                : pending
                  ? 'Resume existing checkout'
                  : failed
                    ? 'Retry subscription payment'
                    : 'Confirm and pay'}
            </button>
          )}
          {pending && !canResume && (
            <p>
              Waiting for a checkout reference. If this persists, contact STELLO support with payment ID{' '}
              {sub.payments[0]?.id}; do not pay again.
            </p>
          )}
        </>
      )}
      {!p.available && !pending && (
        <p role="status">This offer has been retired. Choose an available plan to continue.</p>
      )}
      <Msg error={pay.error} />
      <div className="actions">
        {!pending && !held && <Link to="/onboarding/plans">Change plan</Link>}
        <button className="secondary" onClick={refresh}>
          Refresh payment status
        </button>
      </div>
      {sub.completedAt && <PaymentHistory />}
    </div>
  );
}
function Guide() {
  const { section } = useParams(),
    nav = useNavigate();
  const q = useQuery({
    queryKey: ['/onboarding'],
    queryFn: () => api<Membership>('/onboarding'),
    refetchInterval: (q) =>
      q.state.data?.subscription?.status === 'PENDING_PAYMENT' ||
      q.state.data?.phase === 'EMAIL_VERIFICATION_PENDING'
        ? 4000
        : false,
    refetchOnWindowFocus: true,
  });
  return (
    <div className="guide">
      <header className="guide-nav">
        <Brand />
        <SignOut />
      </header>
      <main className="guide-body">
        <Data q={q}>
          {(m) => {
            const progress = {
              EMAIL_VERIFICATION_PENDING: 1,
              PROFILE_PENDING: 2,
              PLAN_SELECTION_PENDING: 3,
              PAYMENT_PENDING: 4,
              COMPLETED: 5,
            }[m.phase];
            const step =
              section === 'profile' && progress >= 2 && progress < 5 && !m.profileLocked
                ? 2
                : section === 'plans' &&
                    progress >= 3 &&
                    progress < 5 &&
                    m.subscription?.status !== 'PENDING_PAYMENT' &&
                    !m.subscription?.heldPaymentId
                  ? 3
                  : progress;
            return (
              <>
                <aside className="guide-rail">
                  <span className="eyebrow">CREATOR SETUP</span>
                  <h2>Your space on STELLO.</h2>
                  <ol aria-label="Setup progress">
                    {steps.map((v, i) => (
                      <li
                        key={v}
                        aria-current={step === i ? 'step' : undefined}
                        className={i < step ? 'done' : ''}
                      >
                        <i>{i < step ? <Check size={14} /> : i + 1}</i>
                        {v}
                      </li>
                    ))}
                  </ol>
                  <small>Progress is saved after each completed step.</small>
                </aside>
                <section className="guide-card">
                  <span className="eyebrow">
                    STEP {step + 1} OF 6 · {steps[step]}
                  </span>
                  {m.paused ? (
                    <>
                      <h1>Access is paused.</h1>
                      <p>Contact STELLO support to review your account.</p>
                    </>
                  ) : step === 1 ? (
                    <Verify email={m.email} refresh={() => q.refetch()} />
                  ) : step === 2 ? (
                    <ProfileStep m={m} done={() => nav('/onboarding/plans')} />
                  ) : step === 3 ? (
                    <PlanStep m={m} done={() => nav('/onboarding/checkout')} />
                  ) : step === 4 ? (
                    <CheckoutStep m={m} refresh={() => q.refetch()} />
                  ) : (
                    <div className="stack">
                      <CheckCircle2 size={40} />
                      <h1>You’re officially part of STELLO!</h1>
                      <p>
                        Your <strong>{m.subscription?.plan?.name}</strong> membership is active. Your
                        payment has been verified.
                      </p>
                      <p>
                        Paid through {date(m.subscription?.paidThrough)}.{' '}
                        {m.subscription?.nextBillingAt
                          ? 'Next billing: ' + date(m.subscription.nextBillingAt)
                          : 'No automatic charge is scheduled.'}
                      </p>
                      <button
                        onClick={async () => {
                          await cache.invalidateQueries({ queryKey: ['/auth/me'] });
                          nav('/studio', { replace: true });
                        }}
                      >
                        Continue to dashboard
                      </button>
                    </div>
                  )}
                </section>
              </>
            );
          }}
        </Data>
      </main>
    </div>
  );
}
export function Onboard() {
  return (
    <Gate onboard>
      <Guide />
    </Gate>
  );
}
function PaymentHistory() {
  const [page, setPage] = useState(1);
  const q = useData<Charge[]>('/subscription/payments?page=' + page);
  return (
    <section className="panel">
      <h2>Subscription payments</h2>
      <Data q={q}>
        {(rows) => (
          <>
            {rows.length ? (
              <ul className="list">
                {rows.map((c) => (
                  <li key={c.id}>
                    <div>
                      <strong>{c.plan.name}</strong>
                      <small>
                        {date(c.createdAt)} · {c.provider}
                      </small>
                    </div>
                    <span className="pill">{c.held ? 'UNDER REVIEW' : c.status}</span>
                    <strong>{dinars(c.amount)} TND</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No subscription payments yet.</Empty>
            )}
            {(page > 1 || rows.length === 30) && (
              <Pager page={page} count={rows.length} set={setPage} />
            )}
          </>
        )}
      </Data>
    </section>
  );
}
export function SubscriptionSettings() {
  const q = useData<Membership>('/subscription');
  return (
    <>
      <Head tag="STUDIO / MEMBERSHIP" title="Your subscription" />
      <Data q={q}>
        {(m) => (
          <div className="stack">
            <section className="panel stack">
              <span className="eyebrow">CURRENT MEMBERSHIP</span>
              <h2>{m.subscription?.plan?.name}</h2>
              <strong>
                {m.subscription?.status} ·{' '}
                {m.subscription?.plan &&
                  `${dinars(m.subscription.plan.amount)} TND / ${period(m.subscription.plan)}`}
              </strong>
              <p>
                Started {date(m.subscription?.startedAt)} · Paid through{' '}
                {date(m.subscription?.paidThrough)}
              </p>
              <p>
                Next charge: {date(m.subscription?.nextBillingAt)}. No payment method is stored by
                STELLO. This term ends without another charge. To stop, do not renew.
              </p>
              <p>{m.subscription?.plan?.conditions}</p>
              <p>
                Mid-period plan changes and provider cancellation are not available. You can choose an
                available plan for your next term. For payment corrections, give STELLO support your
                subscription ID: {m.subscription?.id}.
              </p>
              {m.phase !== 'COMPLETED' && (
                <Link to="/onboarding">Review or retry membership payment</Link>
              )}
            </section>
            <PaymentHistory />
          </div>
        )}
      </Data>
    </>
  );
}
