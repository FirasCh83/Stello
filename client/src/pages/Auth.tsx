import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { api, cache, upload, type User } from '../lib';
import { Field, Frame, Msg } from '../ui';
import { GoogleSignIn } from './GoogleSignIn';
const schemas = {
  register: z.object({ email: z.email(), password: z.string().min(12).max(128) }),
  login: z.object({ email: z.email(), password: z.string().min(1) }),
  forgot: z.object({ email: z.email() }),
  reset: z.object({ password: z.string().min(12).max(128) }),
  verify: z.object({}),
};
const copy = {
  register: [
    'Create your studio',
    'Set up an account, then make your storefront your own.',
    'Create account',
  ],
  login: ['Welcome back.', 'Sign in to manage your STELLO studio.', 'Sign in'],
  forgot: ['Reset your password', 'We’ll email instructions if an account exists.', 'Send reset link'],
  reset: [
    'Choose a new password',
    'Use at least 12 characters. This link works once.',
    'Save new password',
  ],
  verify: [
    'Verify your email',
    'Confirm your email address before publishing your store.',
    'Verify email',
  ],
};
export function Auth({ mode }: { mode: keyof typeof schemas }) {
  const nav = useNavigate();
  const [cap] = useState(() => window.location.hash.slice(1));
  const f = useForm<{ email: string; password: string }>();
  const m = useMutation({
    mutationFn: async (v: { email: string; password: string }) => {
      const data = schemas[mode].parse(v);
      await api('/auth/' + mode, 'POST', {
        ...data,
        ...(['reset', 'verify'].includes(mode) ? { token: cap } : {}),
      });
      if (mode === 'register' || mode === 'login') {
        cache.clear();
        const u = await api<User>('/auth/me');
        cache.setQueryData(['/auth/me'], u);
        nav(u.role === 'ADMIN' ? '/admin' : u.profile ? '/studio' : '/onboarding', { replace: true });
      } else if (mode === 'verify') {
        await cache.invalidateQueries();
        history.replaceState(null, '', location.pathname);
      } else if (mode === 'reset') history.replaceState(null, '', location.pathname);
    },
  });
  return (
    <Frame>
      <section className="auth panel">
        <KeyRound />
        <span className="eyebrow">CREATOR ACCOUNT</span>
        <h1>{copy[mode][0]}</h1>
        <p>{copy[mode][1]}</p>
        {(mode === 'login' || mode === 'register') && <GoogleSignIn />}
        {mode === 'forgot' && (
          <p>
            Used Google to sign up? <Link to="/login">Continue with Google instead.</Link>
          </p>
        )}
        {m.isSuccess && !['register', 'login'].includes(mode) ? (
          <div className="stack">
            <Msg
              ok={
                mode === 'forgot'
                  ? 'If an account exists, your reset email is on its way.'
                  : mode === 'verify'
                    ? 'Email verified.'
                    : 'Password updated.'
              }
            />
            <Link className="button" to={mode === 'verify' ? '/studio' : '/login'}>
              Continue
            </Link>
          </div>
        ) : (
          <form onSubmit={f.handleSubmit((v) => m.mutate(v))} className="stack">
            {['register', 'login', 'forgot'].includes(mode) && (
              <Field label="Email">
                <input type="email" autoComplete="email" required {...f.register('email')} />
              </Field>
            )}
            {['register', 'login', 'reset'].includes(mode) && (
              <Field label="Password" hint={mode === 'login' ? undefined : 'At least 12 characters.'}>
                <input
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'login' ? 1 : 12}
                  maxLength={128}
                  {...f.register('password')}
                />
              </Field>
            )}
            <Msg error={m.error} />
            <button disabled={m.isPending}>{m.isPending ? 'Working…' : copy[mode][2]}</button>
          </form>
        )}
        {mode === 'login' && (
          <div className="between">
            <Link to="/forgot">Forgot password?</Link>
            <Link to="/register">Create an account</Link>
          </div>
        )}
        {mode === 'register' && (
          <p>
            Already have a studio? <Link to="/login">Sign in</Link>
          </p>
        )}
      </section>
    </Frame>
  );
}
export type ProfileFields = {
  displayName: string;
  username: string;
  bio: string;
  social: string;
  name: string;
  theme: 'INK' | 'CITRUS' | 'ATELIER';
  layout: 'GRID' | 'LIST';
  published: boolean;
};
export const defaultProfile: ProfileFields = {
  displayName: '',
  username: '',
  bio: '',
  social: '',
  name: '',
  theme: 'INK',
  layout: 'GRID',
  published: false,
};
export function ProfileForm({ initial, setup = false }: { initial: ProfileFields; setup?: boolean }) {
  const f = useForm<ProfileFields>({ defaultValues: initial });
  const [step, setStep] = useState(setup ? 1 : 2),
    [file, setFile] = useState<File>(),
    [partial, setPartial] = useState(false);
  const nav = useNavigate();
  const m = useMutation({
    mutationFn: async (v: ProfileFields) => {
      const { social, published, ...rest } = v;
      const socials = social
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      if (
        socials.length > 5 ||
        socials.some((s) => !z.url({ protocol: /^https$/ }).safeParse(s).success)
      )
        throw Error('Add up to five HTTPS links, one per line.');
      if (!partial) {
        await api(setup ? '/auth/onboarding' : '/studio/store', setup ? 'POST' : 'PATCH', {
          ...rest,
          socials,
          ...(setup ? {} : { published }),
        });
        if (setup) setPartial(true);
      }
      if (file) await upload('/studio/avatar', file);
      await cache.invalidateQueries();
      if (setup) nav('/studio', { replace: true });
    },
  });
  const showProfile = !setup || step === 1;
  const canNext = async () => {
    if (await f.trigger(['displayName', 'username'])) setStep(2);
  };
  return (
    <form
      className="stack"
      onSubmit={f.handleSubmit((v) => (setup && step === 1 ? canNext() : m.mutate(v)))}
    >
      {setup && (
        <div className="step">
          STEP {step} OF 2 · {step === 1 ? 'YOUR IDENTITY' : 'YOUR STOREFRONT'}
        </div>
      )}
      {showProfile && (
        <>
          <Field label="Display name">
            <input
              required
              minLength={2}
              maxLength={80}
              {...f.register('displayName', { required: true, minLength: 2 })}
            />
          </Field>
          <Field label="Username" hint="Your store URL: stello.tn/username">
            <input
              required
              pattern="[a-z][a-z0-9\-]{2,31}"
              {...f.register('username', { required: true, pattern: /^[a-z][a-z0-9-]{2,31}$/ })}
            />
          </Field>
          <Field label="Short bio">
            <textarea rows={3} maxLength={500} {...f.register('bio')} />
          </Field>
          <Field label="Social links" hint="One HTTPS link per line, up to five.">
            <textarea rows={2} {...f.register('social')} />
          </Field>
          <Field label="Profile image" hint="Optional · JPEG, PNG or WebP">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setFile(e.target.files?.[0])}
            />
          </Field>
        </>
      )}
      {(!setup || step === 2) && (
        <>
          <Field label="Store name">
            <input required maxLength={80} minLength={2} {...f.register('name')} />
          </Field>
          <Field label="Store theme">
            <select {...f.register('theme')}>
              <option value="INK">Ink · Midnight & violet</option>
              <option value="CITRUS">Citrus · Cream & tangerine</option>
              <option value="ATELIER">Atelier · Rose & plum</option>
            </select>
          </Field>
          <Field label="Product layout">
            <select {...f.register('layout')}>
              <option value="GRID">Gallery grid</option>
              <option value="LIST">Editorial list</option>
            </select>
          </Field>
          {!setup && (
            <label className="check">
              <input type="checkbox" {...f.register('published')} /> Publish my storefront
            </label>
          )}
        </>
      )}
      <Msg error={m.error} ok={m.isSuccess ? 'Store saved.' : undefined} />
      {partial && m.isError && (
        <p>
          Your profile is saved. Retry the image or <Link to="/studio">continue to your studio</Link>.
        </p>
      )}
      <div className="actions">
        {setup && step === 2 && !partial && (
          <button type="button" className="secondary" onClick={() => setStep(1)}>
            Back
          </button>
        )}
        <button disabled={m.isPending}>
          {m.isPending
            ? 'Saving…'
            : setup
              ? step === 1
                ? 'Continue to storefront'
                : 'Open my studio'
              : 'Save store'}
        </button>
      </div>
    </form>
  );
}
