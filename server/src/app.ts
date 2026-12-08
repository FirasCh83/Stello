import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import pino from 'pino';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { HttpError } from './lib.js';
import type { Context } from './context.js';
import { authRoutes } from './modules/auth.js';
import { catalog } from './modules/catalog.js';
import { checkout, webhook } from './modules/commerce.js';
import { delivery } from './modules/delivery.js';
import { role, studio } from './context.js';
import { memberships } from './modules/membership.js';
import { imageRoutes } from './modules/store-images.js';
import { draftRoutes } from './modules/store-drafts.js';
import { subscriptionWebhook, gateway } from './modules/subscription-checkout.js';
import { dashboards } from './modules/dashboard.js';
export const log = pino({ level: process.env.NODE_ENV === 'test' ? 'silent' : 'info' });
export function makeApp(x: Context) {
  if (x.c.NODE_ENV !== 'test' && (x.pay.name !== 'ipay' || gateway(x).name !== 'ipay'))
    throw Error('Test gateway prohibited');
  const app = express();
  if (x.c.TRUST_PROXY)
    app.set(
      'trust proxy',
      x.c.TRUST_PROXY.split(',').map((v) => v.trim()),
    );
  app.disable('x-powered-by');
  app.use(
    helmet({ referrerPolicy: { policy: 'no-referrer' } }),
    cors({ origin: x.c.APP_ORIGIN, credentials: true }),
    cookieParser(),
  );
  app.use((q, s, n) => {
    const rid = randomUUID();
    s.set({ 'X-Request-Id': rid, 'Cache-Control': 'no-store' });
    s.on('finish', () =>
      log.info(
        { rid, method: q.method, route: q.route?.path ?? 'unmatched', status: s.statusCode },
        'request',
      ),
    );
    n();
  });
  app.get('/api/health/live', (_q, s) => s.json({ status: 'live' }));
  app.get('/api/health/ready', async (_q, s) => {
    try {
      await x.db.$queryRaw`SELECT 1 FROM "User" LIMIT 1`;
      s.json({ status: 'ready' });
    } catch {
      s.status(503).json({ status: 'unavailable' });
    }
  });
  app.use(
    '/api',
    rateLimit({
      windowMs: 60000,
      limit: x.c.NODE_ENV === 'test' ? 2000 : 180,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests' },
    }),
  );
  app.post(
    '/api/webhooks/ipay/subscription',
    express.raw({ type: 'application/json', limit: '64kb' }),
    subscriptionWebhook(x),
  );
  app.post('/api/webhooks/ipay', express.raw({ type: 'application/json', limit: '64kb' }), webhook(x));
  app.use('/api', (q, _s, n) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(q.method) &&
      (q.get('origin') !== x.c.APP_ORIGIN || q.get('x-stello-request') !== '1')
    )
      throw new HttpError(403, 'Cross-origin request rejected');
    n();
  });
  app.use(express.json({ limit: '32kb' }));
  app.use('/api/auth', authRoutes(x));
  app.use('/api/studio', role(x, ['CREATOR']), (_q, s, n) => {
    studio(s.locals.actor);
    n();
  });
  app.use(
    '/api',
    imageRoutes(x),
    memberships(x),
    draftRoutes(x),
    catalog(x),
    checkout(x),
    delivery(x),
    dashboards(x),
  );
  app.use((_q, s) => s.status(404).json({ error: 'Not found' }));
  const errors: ErrorRequestHandler = (e, _q, s, n) => {
    if (s.headersSent) {
      n(e);
      return;
    }
    let code = 500,
      msg = 'Something went wrong. Please try again.';
    if (e instanceof HttpError) {
      code = e.status;
      msg = e.message;
    } else if (e instanceof ZodError) {
      code = 422;
      msg = e.issues
        .map((i) => `${i.path.join('.') || 'Request'}: ${i.message}`)
        .slice(0, 4)
        .join('; ');
    } else if (e instanceof multer.MulterError) {
      code = 413;
      msg = 'Upload rejected: choose one file up to 12 MiB';
    } else if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') {
        code = 409;
        msg = 'This email, username or slug is already in use';
      } else if (e.code === 'P2025') {
        code = 404;
        msg = 'Not found';
      } else if (e.code === 'P2034') {
        code = 409;
        msg = 'Concurrent update. Please retry.';
      }
    } else if (e?.type === 'entity.parse.failed' || e?.type === 'entity.too.large') {
      code = e.type === 'entity.too.large' ? 413 : 400;
      msg = 'Invalid request body';
    }
    if (code >= 500)
      log.error({ rid: s.get('X-Request-Id'), code, errorType: e?.name }, 'request failed');
    s.status(code).json({ error: msg, ...(e instanceof HttpError && e.code ? { code: e.code } : {}) });
  };
  app.use(errors);
  return app;
}
