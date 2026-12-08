import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import { makeApp } from '../../server/src/app.js';
import { parseConfig } from '../../server/src/config.js';
import { privateBucket } from '../../server/src/providers/storage.js';
import { ipay } from '../../server/src/providers/ipay.js';
import { hash, token } from '../../server/src/lib.js';
import { paidFixture } from '../support/membership-data.js';
const db = new PrismaClient(),
  c = parseConfig(process.env),
  app = makeApp({ db, c, storage: privateBucket(c), pay: ipay }),
  h = { Origin: c.APP_ORIGIN, 'X-Stello-Request': '1' };
const raw = [token(), token()];
const editor = '/api/studio/store/editor',
  draft = '/api/studio/store/draft';
const session = (i: number) => ({ Cookie: 'stello=' + raw[i], ...h });
let peerId = '',
  imageId = '',
  secondImage = '',
  otherProduct = '';
beforeAll(async () => {
  for (let i = 0; i < 2; i++) {
    const username = `snapshot-${i}`,
      email = username + '@example.test';
    const u = await db.user.create({
      data: {
        email,
        googleSubject: username,
        verifiedAt: new Date(),
        profile: {
          create: {
            username,
            displayName: 'Snapshot ' + i,
            subscription: { create: {} },
            store: { create: { name: 'Snapshot ' + i } },
          },
        },
        sessions: { create: { hash: hash(raw[i]), expiresAt: new Date(Date.now() + 600000) } },
      },
      include: { profile: { include: { store: true } } },
    });
    await paidFixture(db, email);
    if (i === 1) {
      peerId = u.profile!.store!.id;
      otherProduct = (
        await db.product.create({
          data: {
            storeId: peerId,
            title: 'Peer only',
            slug: 'peer',
            kind: 'PDF',
            price: 5000,
            description: 'Other collection',
          },
        })
      ).id;
    }
  }
});
afterAll(() => db.$disconnect());
const get = async (i = 0) => (await request(app).get(editor).set(session(i)).expect(200)).body;
const picture = async (color: string) => {
  const bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: color } })
    .png()
    .toBuffer();
  return (
    await request(app)
      .post('/api/onboarding/images')
      .set(session(0))
      .attach('file', bytes, 'photo.png')
      .expect(201)
  ).body.id as string;
};
describe('published snapshots, images and ownership', () => {
  it('never accepts another creator’s store, product or private image as a write target', async () => {
    const a = await get(),
      b = await get(1);
    expect(a.draft.username).not.toBe(b.draft.username);
    imageId = await picture('navy');
    await request(app)
      .get('/api/onboarding/images/' + imageId)
      .set(session(1))
      .expect(404);
    await request(app)
      .get('/api/onboarding/images/' + imageId)
      .expect(401);
    await request(app)
      .patch(draft)
      .set(session(0))
      .send({ storeId: peerId, revision: b.revision, config: a.draft })
      .expect(422);
    await request(app)
      .patch(draft)
      .set(session(0))
      .send({ revision: a.revision, config: { ...a.draft, order: [otherProduct] } })
      .expect(422);
    await request(app)
      .patch(draft)
      .set(session(1))
      .send({ revision: b.revision, config: { ...b.draft, avatarId: imageId } })
      .expect(422);
    expect(await get(1)).toEqual(b);
  });
  it('keeps the old image and identity public until an explicit publish; unpublish is reversible', async () => {
    let a = await get();
    const patch = async (config: unknown) => {
      const r = await request(app)
        .patch(draft)
        .set(session(0))
        .send({ revision: a.revision, config })
        .expect(200);
      a = await get();
      expect(a.revision).toBe(r.body.revision);
    };
    const action = async (name: string) => {
      await request(app)
        .post('/api/studio/store/' + name)
        .set(session(0))
        .send({ revision: a.revision })
        .expect(200);
      a = await get();
    };
    await patch({ ...a.draft, name: 'Not initial' });
    await action('discard');
    expect(a.draft.name).toBe('Snapshot 0');
    await patch({ ...a.draft, avatarId: imageId });
    await action('publish');
    const live = await request(app).get('/api/stores/snapshot-0').expect(200);
    const original = (await request(app).get(live.body.creator.avatar).expect(200)).body;
    secondImage = await picture('coral');
    await patch({ ...a.draft, username: 'snapshot-new', avatarId: secondImage });
    await request(app).get('/api/stores/snapshot-new').expect(404);
    expect((await request(app).get(live.body.creator.avatar)).body).toEqual(original);
    await action('publish');
    await request(app).get('/api/stores/snapshot-0').expect(404);
    const next = await request(app).get('/api/stores/snapshot-new').expect(200);
    expect((await request(app).get(next.body.creator.avatar)).body).not.toEqual(original);
    await action('unpublish');
    await request(app).get('/api/stores/snapshot-new').expect(404);
    await request(app).get(next.body.creator.avatar).expect(404);
    await action('publish');
    await request(app).get('/api/stores/snapshot-new').expect(200);
  });
});
