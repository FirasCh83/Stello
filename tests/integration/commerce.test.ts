import { registration, paidFixture } from '../support/membership-data.js';
import { afterAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { parseConfig } from '../../server/src/config.js';
import { makeApp } from '../../server/src/app.js';
import { privateBucket } from '../../server/src/providers/storage.js';
import { ipay } from '../../server/src/providers/ipay.js';
import { reconcilePayments } from '../../server/src/modules/reconcile.js';
import { testGateway } from '../support/gateway.js';
import { ticket, unseal } from '../../server/src/lib.js';
import { flushMail, mailTransport, type Letter } from '../../server/src/providers/email.js';
const c = parseConfig(process.env),
  db = new PrismaClient(),
  g = testGateway(),
  storage = privateBucket(c),
  app = makeApp({ c, db, pay: g.pay, storage });
const base = request(app),
  a = request.agent(app),
  b = request.agent(app),
  admin = request.agent(app),
  buyer = request.agent(app);
const h = { Origin: c.APP_ORIGIN, 'X-Stello-Request': '1' };
const pw = 'a-realistic-test-passphrase',
  addr = 'first@example.test';
let pid = '',
  store = '',
  profile = '',
  oid = '',
  ref = '',
  buyerLink = '',
  fileRef = '',
  aid = '';
const product = {
  title: 'Revision notes',
  slug: 'revision',
  description: 'A downloadable revision workbook.',
  kind: 'RESOURCE',
  price: 35005,
};
async function link(to: string, kind: Letter['kind']) {
  const m = await db.mailJob.findFirstOrThrow({
    where: { recipient: to, kind, sentAt: null },
    orderBy: { createdAt: 'desc' },
  });
  return unseal<Letter>(c.APP_KEY, m.sealed).link!.split('#')[1];
}
async function signup(ag: typeof a, mail: string, handle: string) {
  await ag.post('/api/auth/register').set(h).send(registration(mail, pw)).expect(201);
  await ag
    .post('/api/auth/verify')
    .set(h)
    .send({ token: await link(mail, 'VERIFY') })
    .expect(200);
  await ag
    .post('/api/auth/onboarding')
    .set(h)
    .send({ displayName: handle, username: handle, name: handle, theme: 'INK' })
    .expect(201);
  await paidFixture(db, mail);
}
async function buy() {
  const o = await buyer
    .post('/api/checkout')
    .set(h)
    .send({ productId: pid, name: 'Test Buyer', email: 'buyer@example.test' })
    .expect(201);
  return { id: o.body.orderId as string, ref: new URL(o.body.checkoutUrl).pathname.split('/').pop()! };
}
const notice = (r: string, eventId = randomUUID()) => {
  const body = JSON.stringify({ reference: r, eventId });
  return base
    .post('/api/webhooks/ipay')
    .set('Content-Type', 'application/json')
    .set('x-contract-test-signature', g.sign(body))
    .send(body);
};
describe(
  'real PostgreSQL, private S3 protocol, SMTP and application contracts',
  { concurrent: false },
  () => {
    it('migrates, serves readiness and rejects CSRF/unauthorized access', async () => {
      await base.get('/api/health/ready').expect(200);
      await base.get('/api/studio/products').expect(401);
      await base.post('/api/auth/register').send({}).expect(403);
      await base
        .post('/api/auth/register')
        .set({ ...h, Origin: 'https://other.test' })
        .send({})
        .expect(403);
    });
    it('registers, verifies, onboards two isolated creators; rejects duplicate registration and invalid login', async () => {
      await signup(a, addr, 'first-studio');
      await signup(b, 'second@example.test', 'second-studio');
      await base.post('/api/auth/register').set(h).send(registration(addr, pw)).expect(409);
      await base.post('/api/auth/login').set(h).send({ email: addr, password: 'no' }).expect(401);
      const p = (await a.get('/api/auth/me').expect(200)).body;
      store = p.profile.store.id;
      aid = p.id;
      profile = (await db.creatorProfile.findUniqueOrThrow({ where: { userId: p.id } })).id;
      expect(p.verified).toBe(true);
    });
    it('creates/edits products, rejects invalid prices, ownership violations and premature publication', async () => {
      await a
        .post('/api/studio/products')
        .set(h)
        .send({ ...product, price: -1 })
        .expect(422);
      pid = (await a.post('/api/studio/products').set(h).send(product).expect(201)).body.id;
      await a
        .patch('/api/studio/products/' + pid)
        .set(h)
        .send({ title: 'Revision workbook' })
        .expect(200);
      await a
        .patch('/api/studio/products/' + pid)
        .set(h)
        .send({ status: 'PUBLISHED' })
        .expect(422);
      await b
        .patch('/api/studio/products/' + pid)
        .set(h)
        .send({ price: 1 })
        .expect(404);
      await b
        .delete('/api/studio/products/' + pid)
        .set(h)
        .expect(404);
      await base.get('/api/products/' + pid).expect(404);
    });
    it('validates uploads and hides draft stores and unpublished products', async () => {
      await a
        .post(`/api/studio/products/${pid}/file`)
        .set(h)
        .attach('file', Buffer.from('not a PDF'), 'wrong.pdf')
        .expect(422);
      await a
        .post(`/api/studio/products/${pid}/file`)
        .set(h)
        .attach('file', Buffer.from('Private purchased material'), 'workbook.txt')
        .expect(201);
      const file = await db.productFile.findFirstOrThrow({ where: { productId: pid } });
      fileRef = file.key;
      expect((await fetch(`${c.S3_ENDPOINT}/${c.S3_BUCKET}/${file.key}`)).ok).toBe(false);
      await a
        .patch('/api/studio/products/' + pid)
        .set(h)
        .send({ status: 'PUBLISHED' })
        .expect(200);
      await base.get('/api/stores/first-studio').expect(404);
      await a
        .patch('/api/studio/store')
        .set(h)
        .send({
          displayName: 'First Studio',
          username: 'first-studio',
          name: 'Notes',
          bio: '',
          socials: [],
          theme: 'CITRUS',
          layout: 'GRID',
          published: true,
        })
        .expect(200);
      const view = await base.get('/api/stores/first-studio').expect(200);
      expect(view.body.products).toHaveLength(1);
      expect(JSON.stringify(view.body)).not.toContain(fileRef);
      await a
        .patch('/api/studio/products/' + pid)
        .set(h)
        .send({ status: 'DRAFT' })
        .expect(200);
      await base.get('/api/products/' + pid).expect(404);
      await a
        .patch('/api/studio/products/' + pid)
        .set(h)
        .send({ status: 'PUBLISHED' })
        .expect(200);
    });
    it('rejects frontend prices; creates pending snapshots, protects receipts and grants nothing on redirect', async () => {
      await buyer
        .post('/api/checkout')
        .set(h)
        .send({ productId: pid, name: 'Buyer', email: 'b@example.test', price: 1 })
        .expect(422);
      ({ id: oid, ref } = await buy());
      const o = await db.order.findUniqueOrThrow({ where: { id: oid } });
      expect([o.status, o.amount]).toEqual(['PENDING', 35005]);
      await base.get(`/api/receipts/${oid}`).expect(404);
      expect((await buyer.get(`/api/receipts/${oid}?status=success`)).body.status).toBe('PENDING');
      expect(await db.entitlement.count()).toBe(0);
      await b.get(`/api/studio/orders/${oid}`).expect(404);
    });
    it('handles invalid, pending, delayed, failed, expired and mismatched confirmations', async () => {
      await base
        .post('/api/webhooks/ipay')
        .set('Content-Type', 'application/json')
        .send({ x: 1 })
        .expect(401);
      await notice(ref).expect(200);
      expect(await db.entitlement.count()).toBe(0);
      for (const state of ['failed', 'expired'] as const) {
        const o = await buy();
        g.records.get(o.ref)!.e.state = state;
        await notice(o.ref).expect(200);
        expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe(
          state === 'failed' ? 'FAILED' : 'CANCELLED',
        );
      }
      const o = await buy();
      const e = g.records.get(o.ref)!.e;
      e.state = 'captured';
      for (const [field, bad] of Object.entries({
        amount: 99,
        currency: 'EUR',
        beneficiary: 'other',
        orderId: randomUUID(),
        attemptId: randomUUID(),
        reference: 'other',
      })) {
        const original = { ...e };
        Object.assign(e, { [field]: bad });
        expect((await notice(o.ref)).body.result).toBe('mismatch');
        Object.assign(e, original);
      }
      expect((await notice(o.ref)).body.result).toBe('held');
      expect(await db.entitlement.count()).toBe(0);
    });
    it('rechecks a retried pending event and records its authoritative terminal failure only once', async () => {
      const o = await buy(),
        eventId = randomUUID();
      await notice(o.ref, eventId).expect(200);
      g.records.get(o.ref)!.e.state = 'failed';
      expect((await notice(o.ref, eventId)).body.result).toBe('not_paid');
      expect((await notice(o.ref, eventId)).body.result).toBe('duplicate');
      expect(await db.webhookEvent.count({ where: { eventId } })).toBe(1);
      expect(await db.entitlement.count()).toBe(0);
    });
    it('reconciles missed callbacks and failed expiry checks without fabricating a capture', async () => {
      const o = await buy();
      const ctx = { c, db, storage, pay: g.pay };
      g.records.get(o.ref)!.e.state = 'expired';
      const result = await reconcilePayments(ctx, new Date(Date.now() + 1000));
      expect(result.checked).toBeGreaterThan(0);
      expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('CANCELLED');
      expect(await db.entitlement.count()).toBe(0);
    });
    it('retries transient lookup failures and atomically captures once under concurrent duplicate delivery', async () => {
      g.records.get(ref)!.e.state = 'captured';
      const spy = vi.spyOn(g.pay, 'getTransactionStatus').mockRejectedValueOnce(Error('temporary'));
      const eid = randomUUID();
      await notice(ref, eid).expect(503);
      spy.mockRestore();
      const res = await Promise.all([notice(ref, eid), notice(ref, eid)]);
      expect(res.map((r) => r.status)).toEqual([200, 200]);
      expect(await db.creatorSale.count()).toBe(1);
      expect(await db.entitlement.count()).toBe(1);
      expect(await db.mailJob.count({ where: { kind: 'DELIVERY' } })).toBe(1);
      expect((await buyer.get(`/api/receipts/${oid}`)).body.status).toBe('PAID');
      buyerLink = await link('buyer@example.test', 'DELIVERY');
      await notice(ref).expect(200);
    });
    it('rejects unauthorized/expired download and streams only the entitled file via temporary ticket', async () => {
      await base
        .post('/api/delivery')
        .set(h)
        .send({ token: 'z'.repeat(43) })
        .expect(403);
      const t = await base.post('/api/delivery').set(h).send({ token: buyerLink }).expect(200);
      expect(t.body.url).not.toContain(fileRef);
      const d = await base.get(t.body.url).expect(200);
      expect(d.text).toBe('Private purchased material');
      expect(await db.downloadEvent.count()).toBe(1);
      const grant = await db.entitlement.findFirstOrThrow();
      await base.get('/api/download/' + ticket(c.APP_KEY, grant.id, Date.now() - 500)).expect(403);
      await db.entitlement.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
      await base.get(t.body.url).expect(403);
    });
    it('exposes confirmed gross only; admin authorization, moderation, access and audit are enforced', async () => {
      expect((await a.get('/api/studio/overview')).body.gross).toBe('35005');
      expect((await b.get('/api/studio/overview')).body.gross).toBe('0');
      await a.get('/api/admin/stats').expect(403);
      await admin
        .post('/api/auth/register')
        .set(h)
        .send(registration('staff@example.test', pw))
        .expect(201);
      await db.user.update({
        where: { email: 'staff@example.test' },
        data: { role: 'ADMIN', verifiedAt: new Date() },
      });
      await admin.get('/api/admin/list/payments').expect(200);
      for (const [action, target] of [
        ['SUSPEND_STORE', store],
        ['REACTIVATE_STORE', store],
        ['PAUSE_ACCESS', profile],
        ['ACTIVATE_ACCESS', profile],
        ['BLOCK_PRODUCT', pid],
      ]) {
        await admin.post('/api/admin/actions').set(h).send({ action, target }).expect(200);
        if (action === 'SUSPEND_STORE' || action === 'PAUSE_ACCESS')
          await base.get('/api/stores/first-studio').expect(404);
      }
      await base.get('/api/products/' + pid).expect(404);
      expect(await db.auditLog.count({ where: { actor: { email: 'staff@example.test' } } })).toBe(5);
      await a
        .patch('/api/studio/products/' + pid)
        .set(h)
        .send({ status: 'PUBLISHED' })
        .expect(403);
      await a
        .delete('/api/studio/products/' + pid)
        .set(h)
        .expect(204);
      expect((await a.get('/api/studio/orders/' + oid)).body.items[0].title).toBe('Revision workbook');
    });
    it('resets passwords once, revokes sessions, logs out; SMTP jobs survive delivery failure', async () => {
      await base.post('/api/auth/forgot').set(h).send({ email: addr }).expect(202);
      const t = await link(addr, 'RESET');
      await base
        .post('/api/auth/reset')
        .set(h)
        .send({ token: t, password: pw + '2' })
        .expect(200);
      await a.get('/api/auth/me').expect(401);
      await base
        .post('/api/auth/reset')
        .set(h)
        .send({ token: t, password: pw + '3' })
        .expect(400);
      await a
        .post('/api/auth/login')
        .set(h)
        .send({ email: addr, password: pw + '2' })
        .expect(200);
      await a.post('/api/auth/logout').set(h).expect(204);
      await a.get('/api/auth/me').expect(401);
      await flushMail(db, c, async () => {
        throw Error('offline');
      });
      expect((await db.order.findUniqueOrThrow({ where: { id: oid } })).status).toBe('PAID');
      await db.mailJob.updateMany({ where: { sentAt: null }, data: { availableAt: new Date(0) } });
      await flushMail(db, c, mailTransport(c));
      expect((await readdir(process.env.TEST_MAIL_DIR!)).length).toBeGreaterThan(0);
      expect(await db.mailJob.count({ where: { kind: 'DELIVERY', sentAt: { not: null } } })).toBe(1);
    });
    it('default iPay endpoint fails closed and DB refuses an entitlement without a sale', async () => {
      const real = makeApp({ c, db, pay: ipay, storage });
      await request(real).post('/api/webhooks/ipay').send({ status: 'completed' }).expect(503);
      const item = await db.orderItem.findFirstOrThrow({ where: { order: { status: 'FAILED' } } });
      await expect(
        db.entitlement.create({ data: { itemId: item.id, tokenHash: randomUUID() } }),
      ).rejects.toThrow();
      expect(aid).toBeTruthy();
    });
  },
);
afterAll(() => db.$disconnect());
