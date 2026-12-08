import { Router } from 'express';
import { googleAuth } from './google-auth.js';
import { Prisma, type TokenKind } from '@prisma/client';
import argon2 from 'argon2';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { actor, createSession, privateUser, role, sessionKey, type Context } from '../context.js';
import { display, email, fail, hash, HttpError, password, token, username, safeURL } from '../lib.js';
import { queue } from '../providers/email.js';
const options = { type: argon2.argon2id, memoryCost: 32768, timeCost: 3, parallelism: 1 };
const dummy = argon2.hash(token(), options);
async function issue(
  tx: Prisma.TransactionClient,
  x: Context,
  u: { id: string; email: string },
  kind: TokenKind,
) {
  const raw = token();
  await tx.accountToken.deleteMany({ where: { userId: u.id, kind } });
  await tx.accountToken.create({
    data: {
      hash: hash(raw),
      userId: u.id,
      kind,
      expiresAt: new Date(Date.now() + (kind === 'RESET' ? 30 : 1440) * 60000),
    },
  });
  await queue(tx, x.c, {
    kind,
    to: u.email,
    body:
      kind === 'RESET'
        ? 'Reset your password within 30 minutes. If you did not request this, ignore this message.'
        : 'Confirm your email to publish your store. This link expires in 24 hours.',
    link: `${x.c.APP_ORIGIN}/${kind === 'RESET' ? 'reset' : 'verify'}#${raw}`,
  });
}
export function authRoutes(x: Context) {
  const r = Router();
  r.use(
    rateLimit({
      skip: (req) => req.method === 'GET',
      windowMs: 15 * 60000,
      limit: x.c.NODE_ENV === 'test' ? 500 : 60,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many attempts; try later.' },
    }),
  );
  r.use(googleAuth(x));
  r.post('/register', async (q, s) => {
    const a = z.strictObject({ email, password }).parse(q.body);
    const passwordHash = await argon2.hash(a.password, options);
    const u = await x.db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email: a.email, passwordHash } });
      await issue(tx, x, user, 'VERIFY');
      return user;
    });
    await createSession(x, u.id, s);
    s.status(201).json({ ok: true });
  });
  r.post('/login', async (q, s) => {
    const a = z.strictObject({ email, password: z.string().min(1).max(128) }).parse(q.body);
    const u = await x.db.user.findUnique({ where: { email: a.email } });
    const ok = await argon2.verify(u?.passwordHash ?? (await dummy), a.password);
    if (!u?.passwordHash || !ok || u.status !== 'ACTIVE')
      throw new HttpError(401, 'Invalid email or password');
    await createSession(x, u.id, s);
    s.json({ ok: true });
  });
  r.get('/me', async (q, s) => s.json(privateUser(await actor(x, q))));
  r.post('/logout', async (q, s) => {
    const raw = q.cookies[sessionKey(x.c)];
    if (typeof raw === 'string') await x.db.session.deleteMany({ where: { hash: hash(raw) } });
    s.clearCookie(sessionKey(x.c), {
      path: '/',
      httpOnly: true,
      secure: x.c.NODE_ENV === 'production',
      sameSite: 'lax',
    }).sendStatus(204);
  });
  r.post('/forgot', async (q, s) => {
    const a = z.strictObject({ email }).parse(q.body),
      u = await x.db.user.findUnique({ where: { email: a.email } });
    if (u?.status === 'ACTIVE' && u.passwordHash)
      await x.db.$transaction((tx) => issue(tx, x, u, 'RESET'));
    s.status(202).json({ ok: true });
  });
  r.post('/resend', async (q, s) => {
    const u = await actor(x, q);
    if (!u.verifiedAt) await x.db.$transaction((tx) => issue(tx, x, u, 'VERIFY'));
    s.status(202).json({ ok: true });
  });
  for (const kind of ['RESET', 'VERIFY'] as const) {
    r.post(kind === 'RESET' ? '/reset' : '/verify', async (q, s) => {
      const a = (
        kind === 'RESET'
          ? z.strictObject({ token: z.string().length(43), password })
          : z.strictObject({ token: z.string().length(43) })
      ).parse(q.body);
      const passwordHash = 'password' in a ? await argon2.hash(a.password as string, options) : null;
      await x.db.$transaction(async (tx) => {
        const where = {
          hash: hash(a.token),
          kind,
          expiresAt: { gt: new Date() },
          user: { googleSubject: null, status: 'ACTIVE' as const },
        };
        const t = await tx.accountToken.findFirst({ where });
        if (!t || !(await tx.accountToken.deleteMany({ where })).count)
          throw new HttpError(400, 'Link is expired or already used');
        await tx.user.update({
          where: { id: t.userId },
          data: passwordHash ? { passwordHash } : { verifiedAt: new Date() },
        });
        if (passwordHash) {
          await tx.session.deleteMany({ where: { userId: t.userId } });
          await tx.accountToken.deleteMany({ where: { userId: t.userId, kind: 'RESET' } });
        }
      });
      s.json({ ok: true });
    });
  }
  r.post('/onboarding', role(x, ['CREATOR']), async (q, s) => {
    const u = s.locals.actor;
    if (u.profile) fail(409, 'Profile already exists');
    const a = z
      .strictObject({
        displayName: display,
        username,
        bio: z.string().trim().max(500).default(''),
        socials: z.array(safeURL).max(5).default([]),
        name: display,
        theme: z.enum(['INK', 'CITRUS', 'ATELIER']),
        layout: z.enum(['GRID', 'LIST']).default('GRID'),
      })
      .parse(q.body);
    await x.db.creatorProfile.create({
      data: {
        userId: u.id,
        username: a.username,
        displayName: a.displayName,
        bio: a.bio,
        socials: a.socials,
        store: { create: { name: a.name, theme: a.theme, layout: a.layout } },
        subscription: { create: {} },
      },
    });
    s.status(201).json({ ok: true });
  });
  return r;
}
