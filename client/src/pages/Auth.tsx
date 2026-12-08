import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { api, cache, useMe, type User } from '../lib';
import { Field, Frame, Msg } from '../ui';
import { GoogleSignIn } from './GoogleSignIn';
const schemas = {
  register: z.object({
    fullName: z.string().trim().min(2).max(100),
    email: z.email(),
    password: z.string().min(12).max(128),
    passwordConfirmation: z.string(),
  }),
  login: z.object({ email: z.email(), password: z.string().min(1) }),
  forgot: z.object({ email: z.email() }),
  reset: z.object({ password: z.string().min(12).max(128) }),
  verify: z.object({}),
};
const copy = {
  register: [
    'Create your studio',
    'Verify your email, choose your plan and activate your membership to open your studio.',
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
  const existing = useMe(mode === 'register');
  type Values = { email: string; password: string; fullName: string; passwordConfirmation: string };
  const f = useForm<Values>();
  const m = useMutation({
    mutationFn: async (v: Values) => {
      if (mode === 'register' && v.password !== v.passwordConfirmation)
        throw Error('Passwords do not match.');
      const data = schemas[mode].parse(v);
      await api('/auth/' + mode, 'POST', {
        ...data,
        ...(['reset', 'verify'].includes(mode) ? { token: cap } : {}),
      });
      if (mode === 'register' || mode === 'login') {
        cache.clear();
        const u = await api<User>('/auth/me');
        cache.setQueryData(['/auth/me'], u);
        nav(
          u.role === 'ADMIN'
            ? '/admin'
            : u.role === 'CUSTOMER' || u.onboarding === 'COMPLETED'
              ? '/studio'
              : '/onboarding',
          { replace: true },
        );
      } else if (mode === 'verify') {
        await cache.invalidateQueries();
        history.replaceState(history.state, '', location.pathname);
      } else if (mode === 'reset') history.replaceState(history.state, '', location.pathname);
    },
  });
  if (mode === 'register' && existing.data)
    return (
      <Navigate
        replace
        to={
          existing.data.role === 'ADMIN'
            ? '/admin'
            : existing.data.onboarding === 'COMPLETED'
              ? '/studio'
              : '/onboarding'
        }
      />
    );
  return (
    <Frame>
      <section className="auth panel">
        <KeyRound />
        <span className="eyebrow">
          {mode === 'register' ? 'CREATOR SETUP / 01 · ACCOUNT' : 'CREATOR ACCOUNT'}
        </span>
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
            {mode === 'register' && (
              <Field label="Full name">
                <input
                  required
                  autoComplete="name"
                  minLength={2}
                  maxLength={100}
                  {...f.register('fullName')}
                />
              </Field>
            )}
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
            {mode === 'register' && (
              <Field label="Confirm password">
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  maxLength={128}
                  {...f.register('passwordConfirmation')}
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
