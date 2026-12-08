import { registration, paidFixture } from '../support/membership-data.js';
import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import { makeApp } from '../../server/src/app.js';
import { parseConfig } from '../../server/src/config.js';
import { privateBucket } from '../../server/src/providers/storage.js';
import { ipay } from '../../server/src/providers/ipay.js';
import { hash } from '../../server/src/lib.js';
const c = parseConfig(process.env),
  db = new PrismaClient(),
  app = makeApp({ c, db, storage: privateBucket(c), pay: ipay }),
  a = request.agent(app),
  other = request.agent(app),
  staff = request.agent(app),
  h = { Origin: c.APP_ORIGIN, 'X-Stello-Request': '1' },
  pw = 'Local-test-phrase-453';
describe('profile media and access controls', { concurrent: false }, () => {
  it('rejects role injection and expires sessions on the server', async () => {
    await request(app)
      .post('/api/auth/register')
      .set(h)
      .send({ email: 'role-injection@example.test', password: pw, role: 'ADMIN' })
      .expect(422);
    const resp = await a
      .post('/api/auth/register')
      .set(h)
      .send(registration('media-test@example.test', pw))
      .expect(201);
    const cookie = String(resp.headers['set-cookie'][0]);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    await db.session.update({
      where: { hash: hash(cookie.split(';')[0].split('=')[1]) },
      data: { expiresAt: new Date(0) },
    });
    await a.get('/api/auth/me').expect(401);
    await a
      .post('/api/auth/login')
      .set(h)
      .send({ email: 'media-test@example.test', password: pw })
      .expect(200);
    await db.user.update({
      where: { email: 'media-test@example.test' },
      data: { verifiedAt: new Date() },
    });
    await a
      .post('/api/auth/onboarding')
      .set(h)
      .send({ displayName: 'Media Test', username: 'media-test', name: 'Media shelf', theme: 'CITRUS' })
      .expect(201);
    await paidFixture(db, 'media-test@example.test');
  });
  it('stores sanitized avatars and covers privately until publication; other creators cannot change them', async () => {
    await other
      .post('/api/auth/register')
      .set(h)
      .send(registration('media-neighbor@example.test', pw))
      .expect(201);
    await db.user.update({
      where: { email: 'media-neighbor@example.test' },
      data: { verifiedAt: new Date() },
    });
    await other
      .post('/api/auth/onboarding')
      .set(h)
      .send({ displayName: 'Media Peer', username: 'media-peer', name: 'Peer shelf', theme: 'INK' })
      .expect(201);
    await paidFixture(db, 'media-neighbor@example.test');
    const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'navy' } })
      .png()
      .toBuffer();
    await a.post('/api/studio/avatar').set(h).attach('file', image, 'avatar.png').expect(201);
    const product = (
      await a
        .post('/api/studio/products')
        .set(h)
        .send({
          title: 'Media guide',
          slug: 'media',
          kind: 'PDF',
          price: 1000,
          description: 'A test guide.',
        })
        .expect(201)
    ).body;
    await other
      .post(`/api/studio/products/${product.id}/cover`)
      .set(h)
      .attach('file', image, 'cover.png')
      .expect(404);
    await a
      .post(`/api/studio/products/${product.id}/cover`)
      .set(h)
      .attach('file', image, 'cover.png')
      .expect(201);
    const preview = (await a.get('/api/studio/preview').expect(200)).body;
    await a
      .get(preview.creator.avatar)
      .expect('Content-Type', /image\/webp/)
      .expect(200);
    await other.get(preview.creator.avatar).expect(404);
    await request(app).get(`/api/media/cover/${product.id}`).expect(404);
    await a.get(`/api/studio/media/cover/${product.id}`).expect(200);
    await a
      .patch('/api/studio/store')
      .set(h)
      .send({
        displayName: 'Media Test',
        username: 'media-test',
        name: 'Media shelf',
        theme: 'CITRUS',
        layout: 'GRID',
        socials: [],
        bio: '',
        published: true,
      })
      .expect(409); // Stale legacy publish cannot overwrite the newer avatar draft.
    await request(app).get('/api/stores/media-test').expect(404);
  });
  it('audits role changes, denies customer studio access and never grants staff via the browser', async () => {
    await staff
      .post('/api/auth/register')
      .set(h)
      .send(registration('media-staff@example.test', pw))
      .expect(201);
    await db.user.update({ where: { email: 'media-staff@example.test' }, data: { role: 'ADMIN' } });
    const target = (await a.get('/api/auth/me')).body.id;
    await staff.post('/api/admin/actions').set(h).send({ action: 'MAKE_CUSTOMER', target }).expect(200);
    await a.get('/api/auth/me').expect(401);
    await a
      .post('/api/auth/login')
      .set(h)
      .send({ email: 'media-test@example.test', password: pw })
      .expect(200);
    await a.get('/api/studio/products').expect(403);
    await staff.post('/api/admin/actions').set(h).send({ action: 'MAKE_ADMIN', target }).expect(422);
    await staff.post('/api/admin/actions').set(h).send({ action: 'MAKE_CREATOR', target }).expect(200);
    expect(
      await db.auditLog.count({ where: { target, action: { in: ['MAKE_CREATOR', 'MAKE_CUSTOMER'] } } }),
    ).toBe(2);
  });
});
afterAll(() => db.$disconnect());
