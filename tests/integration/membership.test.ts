import { afterAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { makeApp } from '../../server/src/app.js';
import { parseConfig } from '../../server/src/config.js';
import { ipay } from '../../server/src/providers/ipay.js';
import { privateBucket } from '../../server/src/providers/storage.js';
import { termFixture } from '../support/subscription.js';
import { registration } from '../support/membership-data.js';
import { maintainSubscriptions } from '../../server/src/modules/subscription-checkout.js';
import { endOfTerm } from '../../server/src/subscription-state.js';
const db = new PrismaClient(),
  c = parseConfig(process.env),
  g = termFixture(),
  ctx = { db, c, pay: ipay, billing: g.billing, storage: privateBucket(c) },
  app = makeApp(ctx),
  a = request.agent(app),
  peer = request.agent(app),
  admin = request.agent(app),
  h = { Origin: c.APP_ORIGIN, 'X-Stello-Request': '1' };
const pwd = 'Test-password-only-001',
  email = 'membership@example.test';
let planId = '',
  ref = '',
  sid = '';
const notice = (reference: string, eventId = randomUUID()) => {
  const body = JSON.stringify({ reference, eventId });
  return request(app)
    .post('/api/webhooks/ipay/subscription')
    .set('Content-Type', 'application/json')
    .set('x-contract-test-signature', g.sign(body))
    .send(body);
};
const status = () => a.get('/api/subscription').expect(200);
const path = '/api/studio/store/editor';
describe('platform membership and storefront boundary', { concurrent: false }, () => {
  it('requires matching registration, email verification and a persisted profile; never grants pilot dashboard access', async () => {
    await a
      .post('/api/auth/register')
      .set(h)
      .send({ ...registration(email, pwd), passwordConfirmation: 'other' })
      .expect(422);
    await a.post('/api/auth/register').set(h).send(registration(email, pwd)).expect(201);
    expect((await status()).body.phase).toBe('EMAIL_VERIFICATION_PENDING');
    const profile = { username: 'membership', displayName: 'Member', name: 'Member shop' };
    await a.patch('/api/onboarding/profile').set(h).send(profile).expect(403);
    await a.get('/api/studio/overview').expect(409);
    await db.user.update({ where: { email }, data: { verifiedAt: new Date() } });
    expect((await status()).body.phase).toBe('PROFILE_PENDING');
    await a
      .patch('/api/onboarding/profile')
      .set(h)
      .send({ ...profile, socials: ['@invalid'] })
      .expect(422);
    await a.patch('/api/onboarding/profile').set(h).send(profile).expect(200);
    await a.patch('/api/onboarding/profile').set(h).send(profile).expect(200);
    expect((await status()).body.phase).toBe('PLAN_SELECTION_PENDING');
    await a.get(path).expect(403);
    await a.post('/api/auth/logout').set(h).expect(204);
    await a.post('/api/auth/login').set(h).send({ email, password: pwd }).expect(200);
    expect((await status()).body.profile.username).toBe('membership');
  });
  it('only administrators can configure offers; requires explicit selection, reviewed terms and the server price', async () => {
    await admin.post('/api/auth/register').set(h).send(registration('offers@example.test', pwd));
    await db.user.update({ where: { email: 'offers@example.test' }, data: { role: 'ADMIN' } });
    const p = {
      name: 'Membership fixture',
      amount: 19995,
      interval: 'MONTH',
      features: ['Test studio'],
      conditions: 'One fixture period.',
      available: true,
    };
    await a.post('/api/admin/plans').set(h).send(p).expect(403);
    planId = (await admin.post('/api/admin/plans').set(h).send(p).expect(201)).body.id;
    await a.post('/api/subscription/checkout').set(h).send({ planId, acceptTerms: true }).expect(409);
    await a.post('/api/onboarding/plan').set(h).send({ planId }).expect(200);
    await a.post('/api/subscription/checkout').set(h).send({ planId, acceptTerms: false }).expect(422);
    await a
      .post('/api/subscription/checkout')
      .set(h)
      .send({ planId, acceptTerms: true, amount: 1 })
      .expect(422);
    const req = () => a.post('/api/subscription/checkout').set(h).send({ planId, acceptTerms: true });
    await Promise.all([req().expect(200), req().expect(200)]);
    expect(g.records.size).toBe(1);
    ref = [...g.records.keys()][0];
    expect(g.records.get(ref)!.a.amount).toBe(19995);
    sid = (await status()).body.subscription.id;
    expect((await a.get('/api/onboarding?success=true')).body.phase).toBe('PAYMENT_PENDING');
    await a.get('/api/studio/products').expect(403);
    await a.post('/api/onboarding/plan').set(h).send({ planId }).expect(409);
    await request(app).get('/api/subscription').expect(401);
  });
  it('does not activate on a forged notice or failed payment; verified retry activates only once', async () => {
    await request(app).post('/api/webhooks/ipay/subscription').send({ reference: ref }).expect(401);
    g.records.get(ref)!.e.state = 'failed';
    await notice(ref).expect(200);
    expect((await status()).body.subscription.status).toBe('PAYMENT_FAILED');
    await a.get(path).expect(403);
    await a.post('/api/subscription/retry').set(h).send({ planId, acceptTerms: true }).expect(200);
    ref = [...g.records.keys()][1];
    g.records.get(ref)!.e.state = 'captured';
    const eid = randomUUID();
    const both = await Promise.all([notice(ref, eid), notice(ref, eid)]);
    expect(both.map((r) => r.body.result).sort()).toEqual(['activated', 'duplicate']);
    const s = (await status()).body;
    expect(s.phase).toBe('COMPLETED');
    expect(s.subscription.payments).toHaveLength(2);
    await a.get('/api/studio/overview').expect(200);
    expect(await db.order.count({ where: { store: { creator: { user: { email } } } } })).toBe(0);
    await a
      .patch('/api/onboarding/profile')
      .set(h)
      .send({ username: 'another', displayName: 'Test', name: 'New' })
      .expect(409);
  });
  it('keeps revisions private, rejects stale saves, and atomically publishes or restores an owned configuration', async () => {
    let e = (await a.get(path)).body;
    const save = (rev: number, config: unknown) =>
      a.patch('/api/studio/store/draft').set(h).send({ revision: rev, config });
    const d = { ...e.draft, name: 'First edition' };
    await save(e.revision, { ...d, colors: { ...d.colors, button: 'bad' } }).expect(422);
    await save(e.revision, { ...d, avatarId: randomUUID() }).expect(422);
    const pair = await Promise.all([save(e.revision, d), save(e.revision, d)]);
    expect(pair.map((r) => r.status).sort()).toEqual([200, 409]);
    await request(app).get('/api/stores/membership').expect(404);
    e = (await a.get(path)).body;
    await a.post('/api/studio/store/publish').set(h).send({ revision: e.revision }).expect(200);
    e = (await a.get(path)).body;
    await save(e.revision, { ...d, name: 'Only draft' }).expect(200);
    expect((await request(app).get('/api/stores/membership')).body.name).toBe('First edition');
    e = (await a.get(path)).body;
    await a.post('/api/studio/store/discard').set(h).send({ revision: e.revision }).expect(200);
    expect((await a.get(path)).body.draft.name).toBe('First edition');
  });
  it('does not expose another subscription or accept owner selectors; expires before the worker runs', async () => {
    await peer
      .post('/api/auth/register')
      .set(h)
      .send(registration('billing-peer@example.test', pwd))
      .expect(201);
    expect((await peer.get('/api/subscription?subscriptionId=' + sid)).body.subscription).toBe(null);
    await peer
      .post('/api/subscription/retry')
      .set(h)
      .send({ planId, acceptTerms: true, subscriptionId: sid })
      .expect(422);
    await db.platformSubscription.update({
      where: { id: sid },
      data: { paidThrough: new Date(Date.now() - 1000) },
    });
    await a.get(path).expect(403);
    expect((await status()).body.subscription.status).toBe('EXPIRED');
    await maintainSubscriptions(ctx);
    expect((await db.platformSubscription.findUniqueOrThrow({ where: { id: sid } })).status).toBe(
      'EXPIRED',
    );
  });
  it('recovers a missed callback for an explicitly purchased renewal without repeating onboarding', async () => {
    const prior = (await status()).body.subscription;
    await a.post('/api/subscription/checkout').set(h).send({ planId, acceptTerms: true }).expect(200);
    const [r, rec] = [...g.records].at(-1)!;
    rec.e.state = 'captured';
    const markStale = () =>
      db.subscriptionPayment.update({
        where: { provider_reference: { provider: g.billing.name, reference: r } },
        data: { updatedAt: new Date(0) },
      });
    await markStale();
    vi.spyOn(g.billing, 'getTransactionStatus').mockRejectedValueOnce(Error('temporary outage'));
    await maintainSubscriptions(ctx);
    expect((await status()).body.subscription.status).toBe('PENDING_PAYMENT');
    await markStale();
    await maintainSubscriptions(ctx);
    const renewed = (await status()).body.subscription;
    expect(renewed.status).toBe('ACTIVE');
    expect(renewed.completedAt).toBe(prior.completedAt);
    expect(renewed.lastSuccessfulAt).not.toBe(prior.lastSuccessfulAt);
    expect(renewed.nextBillingAt).toBeNull();
    await a.get(path).expect(200);
    await db.platformSubscription.update({ where: { id: sid }, data: { paidThrough: new Date(0) } });
  });
  it('does not duplicate a checkout with an ambiguous create result, even across two sessions', async () => {
    const mail = 'billing-peer@example.test';
    await db.user.update({ where: { email: mail }, data: { verifiedAt: new Date() } });
    await peer
      .patch('/api/onboarding/profile')
      .set(h)
      .send({ displayName: 'Peer Studio', name: 'Peer Catalog', username: 'billing-peer' })
      .expect(200);
    await peer.post('/api/onboarding/plan').set(h).send({ planId }).expect(200);
    const second = request.agent(app);
    await second.post('/api/auth/login').set(h).send({ email: mail, password: pwd }).expect(200);
    const create = vi
      .spyOn(g.billing, 'createCheckout')
      .mockRejectedValueOnce(Error('ambiguous create'));
    try {
      for (const ag of [peer, second]) {
        const res = await ag
          .post('/api/subscription/checkout')
          .set(h)
          .send({ planId, acceptTerms: true })
          .expect(200);
        expect(res.body.checkoutUrl).toBeNull();
      }
      expect(create).toHaveBeenCalledTimes(1);
      expect((await peer.get('/api/subscription/payments?subscriptionId=' + sid)).body).toHaveLength(1);
      await peer.get(path).expect(403);
    } finally {
      create.mockRestore();
    }
  });
  it('fails closed without an adapter and quarantines mismatched renewal evidence', async () => {
    const off = request.agent(makeApp({ ...ctx, billing: undefined }));
    await off.post('/api/auth/login').set(h).send({ email, password: pwd });
    await off.post('/api/subscription/checkout').set(h).send({ planId, acceptTerms: true }).expect(503);
    const before = await db.subscriptionPayment.count({ where: { subscriptionId: sid } });
    await a.post('/api/subscription/checkout').set(h).send({ planId, acceptTerms: true }).expect(200);
    const r = [...g.records.keys()].at(-1)!;
    const v = g.records.get(r)!.e;
    v.state = 'captured';
    v.amount++;
    expect((await notice(r)).body.result).toBe('mismatch');
    v.amount--;
    expect((await notice(r)).body.result).toBe('held');
    await a.get(path).expect(403);
    expect(await db.subscriptionPayment.count({ where: { subscriptionId: sid } })).toBe(before + 1);
  });
  it('retires an offer without changing previously accepted prices or payment history', async () => {
    await admin
      .patch('/api/admin/plans/' + planId)
      .set(h)
      .send({ available: false })
      .expect(200);
    expect((await a.get('/api/onboarding/plans')).body.map((p: { id: string }) => p.id)).not.toContain(
      planId,
    );
    await expect(
      db.subscriptionPlan.update({ where: { id: planId }, data: { amount: 1 } }),
    ).rejects.toThrow();
    const current = (await status()).body.subscription;
    expect(current.plan.amount).toBe(19995);
    expect(current.payments.every((p: { amount: number }) => p.amount === 19995)).toBe(true);
  });
  it('clamps calendar billing periods, including leap years', () => {
    expect(endOfTerm(new Date('2028-01-31T12:00Z'), 'MONTH').toISOString()).toBe(
      '2028-02-29T12:00:00.000Z',
    );
  });
});
afterAll(() => db.$disconnect());
