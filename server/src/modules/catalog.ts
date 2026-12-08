import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { oneFile as form, saveImage } from './store-images.js';
import { snapshots, changeDraft, revision } from './store-drafts.js';
import { palettes } from '../shared/store-design.js';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { studio, type Context, type Actor } from '../context.js';
import { display, fail, HttpError, id, safeURL, username } from '../lib.js';
import { image, inspectFile, scan } from '../providers/file-policy.js';
export const active: Prisma.StoreWhereInput = {
  published: true,
  suspended: false,
  creator: {
    user: { role: 'CREATOR', status: 'ACTIVE', verifiedAt: { not: null } },
    subscription: { access: { in: ['PILOT', 'ACTIVE'] } },
  },
};
export const listed: Prisma.ProductWhereInput = {
  status: 'PUBLISHED',
  moderated: false,
  store: active,
};
const fields = {
  id: true,
  title: true,
  slug: true,
  description: true,
  price: true,
  currency: true,
  status: true,
  kind: true,
  coverKey: true,
  moderated: true,
  updatedAt: true,
} as const;
const fileInfo = { id: true, filename: true, size: true, scanned: true } as const;
type Selected = Prisma.ProductGetPayload<{ select: typeof fields }>;
function card(p: Selected, privateView = false) {
  const { coverKey, ...rest } = p;
  return {
    ...rest,
    cover: coverKey
      ? `/api/${privateView ? 'studio/' : ''}media/cover/${p.id}?v=${p.updatedAt.getTime()}`
      : null,
  };
}
const productBody = z.strictObject({
  title: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(80),
  description: z.string().trim().min(5).max(4000),
  kind: z.enum(['PDF', 'EBOOK', 'TEMPLATE', 'RESOURCE']),
  price: z.number().int().min(1).max(1000000000),
});
async function own(x: Context, u: Actor, pid: unknown) {
  const { store } = studio(u);
  const p = await x.db.product.findFirst({
    where: { id: id.parse(pid), storeId: store.id, status: { not: 'ARCHIVED' } },
  });
  if (!p) throw new HttpError(404, 'Product not found');
  return p;
}
async function profilePage(x: Context, where: Prisma.StoreWhereInput, preview = false) {
  const data = await x.db.store.findFirst({
    where,
    select: {
      id: true,
      name: true,
      theme: true,
      layout: true,
      published: true,
      draftConfig: preview,
      publishedConfig: true,
      publishedRevision: true,
      creator: {
        select: {
          id: true,
          username: true,
          displayName: true,
          bio: true,
          socials: true,
          avatarKey: true,
        },
      },
      products: {
        where: preview ? { status: { not: 'ARCHIVED' } } : { status: 'PUBLISHED', moderated: false },
        orderBy: { createdAt: 'desc' },
        select: fields,
      },
    },
  });
  if (!data) throw new HttpError(404, 'Store not found');
  const { avatarKey, ...creator } = data.creator;
  const { draft, publishedConfig } = snapshots(
    { ...data, draftConfig: data.draftConfig ?? null },
    data.creator,
  );
  const d = preview ? draft : (publishedConfig ?? draft);
  const visible = new Set(data.products.map((p) => p.id));
  return {
    id: data.id,
    published: data.published,
    name: d.name,
    theme: d.theme,
    layout: d.layout,
    config: { ...d, order: d.order.filter((id) => visible.has(id)) },
    creator: {
      ...creator,
      username: d.username,
      displayName: d.displayName,
      bio: d.bio,
      socials: d.socials,
      avatar: d.avatarId
        ? preview
          ? `/api/onboarding/images/${d.avatarId}`
          : `/api/media/avatar/${creator.id}?v=${d.avatarId}`
        : null,
    },
    products: data.products.map((p) => card(p, preview)),
  };
}
export function catalog(x: Context) {
  const r = Router();
  r.get('/stores/:handle', async (q, s) =>
    s.json(
      await profilePage(x, {
        AND: [active, { creator: { username: username.parse(q.params.handle) } }],
      }),
    ),
  );
  r.get('/products/:id', async (q, s) => {
    const p = await x.db.product.findFirst({
      where: { ...listed, id: id.parse(q.params.id) },
      select: {
        ...fields,
        store: {
          select: {
            id: true,
            name: true,
            theme: true,
            creator: { select: { username: true, displayName: true } },
          },
        },
      },
    });
    if (!p) throw new HttpError(404, 'Product not found');
    s.json({
      ...card(p),
      store: p.store,
      checkoutAvailable: x.pay.enabled && !!x.pay.beneficiary(p.store.id),
    });
  });
  r.post('/products/:id/report', async (q, s) => {
    const { reason } = z.strictObject({ reason: z.string().trim().min(8).max(500) }).parse(q.body);
    const p = await x.db.product.findFirst({
      where: { ...listed, id: id.parse(q.params.id) },
      select: { id: true },
    });
    if (!p) throw new HttpError(404, 'Product not found');
    await x.db.report.create({ data: { productId: p.id, reason } });
    s.status(201).json({ ok: true });
  });

  r.get('/studio/preview', async (_q, s) =>
    s.json(await profilePage(x, { id: studio(s.locals.actor).store.id }, true)),
  );
  r.patch('/studio/store', async (q, s) => {
    const u: Actor = s.locals.actor,
      { store, profile } = studio(u);
    const a = z
      .strictObject({
        displayName: display,
        username,
        bio: z.string().trim().max(500),
        socials: z.array(safeURL).max(5),
        name: display,
        theme: z.enum(['INK', 'CITRUS', 'ATELIER']),
        layout: z.enum(['GRID', 'LIST']),
        published: z.boolean(),
        revision: revision.optional(),
      })
      .parse(q.body);
    const snap = snapshots(store, profile).draft;
    const { published, revision: expected, ...settings } = a;
    const config = {
      ...snap,
      ...settings,
      colors: snap.theme === a.theme ? snap.colors : palettes[a.theme],
    };
    // Legacy single-submit clients can bootstrap revision zero; never silently clobber a newer draft.
    if (!published && store.published) throw new HttpError(409, 'Use the versioned unpublish action');
    s.json(await changeDraft(x, u, expected ?? 0, published ? 'publish' : 'save', config));
  });
  r.post('/studio/avatar', form, async (q, s) => {
    const u: Actor = s.locals.actor,
      { store, profile } = studio(u);
    const asset = await saveImage(x, u.id, q.file);
    s.status(201).json(
      await changeDraft(x, u, store.revision, 'save', {
        ...snapshots(store, profile).draft,
        avatarId: asset.id,
      }),
    );
  });
  r.get('/studio/products', async (_q, s) => {
    const { store } = studio(s.locals.actor);
    const a = await x.db.product.findMany({
      where: { storeId: store.id, status: { not: 'ARCHIVED' } },
      orderBy: { createdAt: 'desc' },
      select: { ...fields, files: { select: fileInfo, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    s.json(a.map((p) => card(p, true)));
  });
  r.post('/studio/products', async (q, s) => {
    const { store } = studio(s.locals.actor);
    const p = await x.db.product.create({
      data: { ...productBody.parse(q.body), storeId: store.id },
      select: fields,
    });
    s.status(201).json(card(p, true));
  });
  r.get('/studio/products/:id', async (q, s) => {
    const p = await own(x, s.locals.actor, q.params.id);
    const f = await x.db.productFile.findFirst({
      where: { productId: p.id },
      select: fileInfo,
      orderBy: { createdAt: 'desc' },
    });
    s.json({ ...card(p, true), file: f });
  });
  r.patch('/studio/products/:id', async (q, s) => {
    const p = await own(x, s.locals.actor, q.params.id);
    const data = productBody
      .partial()
      .extend({ status: z.enum(['PUBLISHED', 'DRAFT']).optional() })
      .parse(q.body);
    if (data.status === 'PUBLISHED') {
      if (p.moderated) fail(403, 'Product is under moderation');
      if (!s.locals.actor.verifiedAt) fail(403, 'Verify your email first');
      if (
        !(await x.db.productFile.findFirst({
          where: { productId: p.id, ...(x.c.NODE_ENV === 'production' ? { scanned: true } : {}) },
        }))
      )
        fail(422, 'Upload a validated product file first');
    }
    await x.db.product.update({ where: { id: p.id }, data });
    s.json({ ok: true });
  });
  r.delete('/studio/products/:id', async (q, s) => {
    const p = await own(x, s.locals.actor, q.params.id);
    await x.db.product.update({ where: { id: p.id }, data: { status: 'ARCHIVED' } });
    s.sendStatus(204);
  });
  for (const key of ['cover', 'file'] as const) {
    const path = `/studio/products/:id/${key}`;
    r.post(
      path,
      async (q, s, next) => {
        s.locals.owner = await own(x, s.locals.actor, q.params.id);
        next();
      },
      form,
      async (q, s) => {
        const f = q.file;
        if (!f) throw new HttpError(422, 'Choose a file');
        const owner = s.locals.owner;
        let bytes = f.buffer;
        let info: { filename: string; mime: string } | undefined;
        let scanned = false;
        if (key === 'file') {
          info = inspectFile(f.originalname, bytes);
          scanned = await scan(x.c, bytes);
        } else {
          bytes = await image(bytes);
          await scan(x.c, bytes);
        }
        const object = `${key}/${randomUUID()}`;
        await x.storage.put(object, bytes, info?.mime ?? 'image/webp');
        try {
          if (key === 'file' && info)
            await x.db.productFile.create({
              data: { ...info, productId: owner.id, key: object, size: bytes.length, scanned },
            });
          else await x.db.product.update({ where: { id: owner.id }, data: { coverKey: object } });
        } catch (e) {
          await x.storage.remove(object).catch(() => {});
          throw e;
        }
        const old = key === 'cover' ? owner.coverKey : null;
        if (old) await x.storage.remove(old).catch(() => {});
        s.status(201).json({ ok: true });
      },
    );
  }
  for (const priv of [false, true])
    r.get(`${priv ? '/studio' : ''}/media/:kind/:id`, async (q, s) => {
      const uid = id.parse(q.params.id);
      const st = priv ? studio(s.locals.actor) : null;
      let key: string | null | undefined;
      if (q.params.kind === 'cover')
        key = (
          await x.db.product.findFirst({
            where: { id: uid, ...(st ? { storeId: st.store.id } : listed) },
            select: { coverKey: true },
          })
        )?.coverKey;
      else if (q.params.kind === 'avatar')
        key = (
          await x.db.creatorProfile.findFirst({
            where: { id: uid, ...(st ? { userId: s.locals.actor.id } : { store: active }) },
            select: { avatarKey: true },
          })
        )?.avatarKey;
      if (!key) throw new HttpError(404, 'Image not found');
      const input = await x.storage.read(key);
      s.type('image/webp');
      await pipeline(input, s);
    });
  return r;
}
