import type { PrismaClient, Role } from '@prisma/client';
import type { Config } from './config.js';
import type { SubscriptionGateway } from './providers/subscription.js';
import type { PaymentProvider } from './providers/payment.js';
import type { Storage } from './providers/storage.js';
import type { RequestHandler, Request, Response } from 'express';
import { hash, HttpError, token } from './lib.js';
import { onboardingState } from './subscription-state.js';
export interface Context {
  billing?: SubscriptionGateway;
  db: PrismaClient;
  c: Config;
  storage: Storage;
  pay: PaymentProvider;
}
export const sessionKey = (c: Config) => (c.NODE_ENV === 'production' ? '__Host-stello' : 'stello');
export async function createSession(x: Context, uid: string, s: Response) {
  const raw = token(),
    age = 7 * 86400000;
  await x.db.session.create({
    data: { hash: hash(raw), userId: uid, expiresAt: new Date(Date.now() + age) },
  });
  s.cookie(sessionKey(x.c), raw, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: x.c.NODE_ENV === 'production',
    maxAge: age,
  });
}
export async function actor(x: Context, r: Request) {
  const raw = r.cookies[sessionKey(x.c)];
  if (typeof raw !== 'string') throw new HttpError(401, 'Sign in to continue');
  const s = await x.db.session.findUnique({
    where: { hash: hash(raw) },
    include: { user: { include: { profile: { include: { store: true, subscription: true } } } } },
  });
  if (!s || s.expiresAt <= new Date() || s.user.status !== 'ACTIVE')
    throw new HttpError(401, 'Session expired or unavailable');
  return s.user;
}
export type Actor = Awaited<ReturnType<typeof actor>>;
export const role =
  (x: Context, roles: Role[]): RequestHandler =>
  async (r, s, next) => {
    const user = await actor(x, r);
    if (!roles.includes(user.role)) throw new HttpError(403, 'Access denied');
    s.locals.actor = user;
    next();
  };
export function studio(u: Actor) {
  if (!u.profile?.store) throw new HttpError(409, 'Complete your creator profile first');
  if (
    !u.profile.subscription ||
    u.profile.subscription.access === 'PAUSED' ||
    u.profile.store.suspended
  )
    throw new HttpError(403, 'Creator access is paused');
  if (onboardingState(u) !== 'COMPLETED')
    throw new HttpError(403, 'An active, verified subscription is required');
  return { profile: u.profile, store: u.profile.store };
}
export function privateUser(u: Actor) {
  return {
    id: u.id,
    fullName: u.fullName,
    onboarding: onboardingState(u),
    paidThrough: u.profile?.subscription?.paidThrough ?? null,
    email: u.email,
    role: u.role,
    verified: !!u.verifiedAt,
    status: u.status,
    profile: u.profile
      ? {
          displayName: u.profile.displayName,
          username: u.profile.username,
          bio: u.profile.bio,
          socials: u.profile.socials,
          hasAvatar: !!u.profile.avatarKey,
          access: u.profile.subscription?.access,
          store: u.profile.store && {
            id: u.profile.store.id,
            name: u.profile.store.name,
            theme: u.profile.store.theme,
            layout: u.profile.store.layout,
            published: u.profile.store.published,
            suspended: u.profile.store.suspended,
          },
        }
      : null,
  };
}
