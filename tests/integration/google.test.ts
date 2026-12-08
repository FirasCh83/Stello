import { registration } from '../support/membership-data.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { makeApp } from '../../server/src/app.js';
import { parseConfig } from '../../server/src/config.js';
import { hash } from '../../server/src/lib.js';
import { ipay } from '../../server/src/providers/ipay.js';
import { privateBucket } from '../../server/src/providers/storage.js';
import { googleFixture } from '../support/google.js';

const c = parseConfig(process.env),
  db = new PrismaClient(),
  ctx = { c, db, storage: privateBucket(c), pay: ipay };
const app = makeApp(ctx),
  google = googleFixture(c),
  h = { Origin: c.APP_ORIGIN, 'X-Stello-Request': '1' };
const id = () => ({ sub: randomUUID(), email: `${randomUUID()}@example.test` });
const cookieLines = (res: request.Response): string[] =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []);
const sessions = (res: request.Response) =>
  cookieLines(res).filter((line) => line.startsWith('stello='));
async function start() {
  const res = await request(app).post('/api/auth/google/start').set(h).expect(200);
  const set = cookieLines(res)[0];
  expect(set).toContain('HttpOnly');
  expect(set).toContain('SameSite=Lax');
  expect(set).toContain('Max-Age=600');
  expect(res.text).not.toContain(c.GOOGLE_CLIENT_SECRET);
  return { url: new URL(res.body.url), cookie: set.split(';')[0] };
}
const finish = (url: URL, cookie: string) =>
  request(app)
    .get(url.pathname + url.search)
    .set('Cookie', cookie)
    .expect(303);
async function login(identity: Record<string, unknown>, badSignature = false) {
  const { url, cookie } = await start();
  return finish(google.authorize(url, identity, badSignature), cookie);
}
beforeAll(() => vi.stubGlobal('fetch', google.transport));
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$disconnect();
});

describe('Google identity boundary (offline signed OIDC responses)', () => {
  it('hides an unconfigured provider, rejects partial config, and requires same-origin initiation', async () => {
    const off = makeApp({ ...ctx, c: { ...c, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' } });
    await request(off).get('/api/auth/providers').expect(200, { google: false });
    await request(off).post('/api/auth/google/start').set(h).expect(503);
    expect(() => parseConfig({ ...process.env, GOOGLE_CLIENT_SECRET: '' })).toThrow(/both/);
    await request(app).get('/api/auth/providers').expect(200, { google: true });
    await request(app)
      .post('/api/auth/google/start')
      .set('Origin', 'https://other.example.test')
      .expect(403);
  });
  it('creates one verified Gmail creator, signs them back in, and does not add a password through recovery', async () => {
    const identity = { ...id(), email: randomUUID() + '@gmail.com', hd: undefined };
    const result = await login(identity);
    expect(result.headers.location).toBe('/onboarding');
    const cookie = sessions(result)[0].split(';')[0];
    const me = (await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200)).body;
    expect(me).toMatchObject({ role: 'CREATOR', verified: true, email: identity.email });
    expect(me).not.toHaveProperty('googleSubject');
    await request(app).get('/api/admin/stats').set('Cookie', cookie).expect(403);
    const where = { googleSubject: identity.sub };
    expect(await db.user.findUniqueOrThrow({ where })).toMatchObject({ id: me.id, passwordHash: null });
    await request(app).post('/api/auth/forgot').set(h).send({ email: identity.email }).expect(202);
    expect(await db.accountToken.count({ where: { userId: me.id } })).toBe(0);
    await request(app)
      .post('/api/auth/login')
      .set(h)
      .send({ email: identity.email, password: 'not-a-credential' })
      .expect(401);
    await request(app).post('/api/auth/logout').set(h).set('Cookie', cookie).expect(204);
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    const again = await login(identity);
    expect(
      (
        await request(app)
          .get('/api/auth/me')
          .set('Cookie', sessions(again)[0].split(';')[0])
          .expect(200)
      ).body.id,
    ).toBe(me.id);
    expect(await db.user.count({ where })).toBe(1);
  });
  it('binds the one-time callback to its browser, expiry and PKCE; parallel callbacks create at most one session', async () => {
    const { url, cookie } = await start(),
      identity = id(),
      cb = google.authorize(url, identity),
      other = await start();
    const before = google.exchanges();
    expect((await finish(cb, other.cookie)).headers.location).toBe('/login?google=retry');
    const changed = new URL(cb);
    changed.searchParams.set('state', other.url.searchParams.get('state')!);
    expect((await finish(changed, cookie)).headers.location).toBe('/login?google=retry');
    expect(google.exchanges()).toBe(before);
    const pair = await Promise.all([finish(cb, cookie), finish(cb, cookie)]);
    expect(pair.map((r) => r.headers.location).sort()).toEqual(['/login?google=retry', '/onboarding']);
    expect(google.exchanges()).toBe(before + 1);
    const stale = await start();
    await db.googleLoginAttempt.update({
      where: { hash: hash(stale.cookie.split('=')[1] + ':' + stale.url.searchParams.get('state')) },
      data: { expiresAt: new Date(0) },
    });
    expect((await finish(google.authorize(stale.url, id()), stale.cookie)).headers.location).toBe(
      '/login?google=retry',
    );
    const changedChallenge = await start();
    changedChallenge.url.searchParams.set('code_challenge', 'wrong-challenge');
    expect(
      (await finish(google.authorize(changedChallenge.url, id()), changedChallenge.cookie)).headers
        .location,
    ).toBe('/login?google=retry');
  });
  it.each([
    ['invalid signature', {}, true],
    ['wrong issuer', { iss: 'https://other.example.test' }, false],
    ['wrong audience', { aud: 'different-client' }, false],
    ['wrong presenter', { azp: 'different-client' }, false],
    ['expired', { exp: 1 }, false],
    ['wrong nonce', { nonce: 'not-this-flow' }, false],
    ['unverified mailbox', { email_verified: false }, false],
  ] as const)('rejects %s without creating an account or session', async (_name, bad, sig) => {
    const identity = id(),
      res = await login({ ...identity, ...bad }, sig);
    expect(res.headers.location).toBe('/login?google=retry');
    expect(sessions(res)).toEqual([]);
    expect(await db.user.count({ where: { googleSubject: identity.sub } })).toBe(0);
  });
  it('declines non-authoritative third-party mailboxes and consumes cancellation without a token exchange', async () => {
    const res = await login({ ...id(), hd: undefined });
    expect(res.headers.location).toBe('/login?google=email');
    expect(sessions(res)).toEqual([]);
    const { url, cookie } = await start(),
      cb = new URL(url.searchParams.get('redirect_uri')!);
    cb.search = new URLSearchParams({
      error: 'access_denied',
      state: url.searchParams.get('state')!,
    }).toString();
    const before = google.exchanges();
    expect((await finish(cb, cookie)).headers.location).toBe('/login?google=cancelled');
    expect((await finish(cb, cookie)).headers.location).toBe('/login?google=retry');
    expect(google.exchanges()).toBe(before);
  });
  it('never auto-links existing password accounts, including unverified and privileged accounts', async () => {
    for (const verified of [false, true]) {
      const identity = id();
      await request(app)
        .post('/api/auth/register')
        .set(h)
        .send(registration(identity.email, 'Local-password-only-01'))
        .expect(201);
      if (verified)
        await db.user.update({
          where: { email: identity.email },
          data: { verifiedAt: new Date(), role: 'ADMIN' },
        });
      const original = await db.user.findUniqueOrThrow({ where: { email: identity.email } });
      const result = await login(identity);
      expect(result.headers.location).toBe('/login?google=existing');
      expect(sessions(result)).toEqual([]);
      expect(await db.user.findUniqueOrThrow({ where: { id: original.id } })).toEqual(original);
    }
  });
  it('rejects a changed email, a reassigned mailbox or a suspended Google identity', async () => {
    const identity = id();
    expect((await login(identity)).headers.location).toBe('/onboarding');
    for (const [changed, reason] of [
      [{ ...identity, email: id().email }, 'unavailable'],
      [{ ...identity, sub: randomUUID() }, 'existing'],
    ] as const) {
      const res = await login(changed);
      expect(res.headers.location).toBe('/login?google=' + reason);
      expect(sessions(res)).toEqual([]);
    }
    await db.user.update({ where: { googleSubject: identity.sub }, data: { status: 'SUSPENDED' } });
    const denied = await login(identity);
    expect(denied.headers.location).toBe('/login?google=unavailable');
    expect(sessions(denied)).toEqual([]);
  });
});
