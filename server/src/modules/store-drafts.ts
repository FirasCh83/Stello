import { Router } from 'express';
import type { CreatorProfile, Store } from '@prisma/client';
import { z } from 'zod';
import { studio, type Actor, type Context } from '../context.js';
import { HttpError } from '../lib.js';
import { baseDesign, designSchema, type Design } from '../shared/store-design.js';
import { ownedImage } from './store-images.js';
type Identity = Pick<
  CreatorProfile,
  'id' | 'displayName' | 'username' | 'socials' | 'bio' | 'avatarKey'
>;
export function snapshots(
  s: Pick<Store, 'name' | 'theme' | 'layout' | 'draftConfig' | 'publishedConfig' | 'publishedRevision'>,
  p: Identity,
) {
  const base = () =>
    baseDesign({
      name: s.name,
      theme: s.theme,
      layout: s.layout,
      displayName: p.displayName,
      username: p.username,
      bio: p.bio,
      socials: p.socials,
      avatarId: p.avatarKey ? p.id : null,
    });
  const published = s.publishedConfig
    ? designSchema.parse(s.publishedConfig)
    : s.publishedRevision !== null
      ? base()
      : null;
  return {
    publishedConfig: published,
    draft: s.draftConfig ? designSchema.parse(s.draftConfig) : (published ?? base()),
  };
}
export const revision = z.number().int().nonnegative().max(2147483646);
export async function changeDraft(
  x: Context,
  u: Actor,
  expected: number,
  action: 'save' | 'publish' | 'restore' | 'unpublish',
  input?: Design,
) {
  const { store } = studio(u);
  return x.db.$transaction(async (tx) => {
    // Claim the exact revision first. All other edits (including legacy endpoints) participate in this CAS.
    const claim = await tx.store.updateMany({
      where: { id: store.id, creator: { userId: u.id }, revision: expected, suspended: false },
      data: { revision: { increment: 1 } },
    });
    if (!claim.count)
      throw new HttpError(409, 'A newer draft exists. Reload it before saving.', 'DRAFT_CONFLICT');
    const row = await tx.store.findUniqueOrThrow({
        where: { id: store.id },
        include: { creator: true },
      }),
      snap = snapshots(row, row.creator);
    if (action === 'unpublish') {
      await tx.store.update({ where: { id: row.id }, data: { published: false } });
      return { revision: row.revision };
    }
    let design = action === 'restore' ? snap.publishedConfig : (input ?? snap.draft);
    if (!design) {
      const original = row.creator.avatarKey
        ? await tx.storeImage.findFirst({
            where: { userId: u.id, key: row.creator.avatarKey },
            select: { id: true },
          })
        : null;
      design = baseDesign({
        name: row.name,
        theme: row.theme,
        layout: row.layout,
        username: row.creator.username,
        displayName: row.creator.displayName,
        bio: row.creator.bio,
        socials: row.creator.socials,
        avatarId: original?.id ?? null,
      });
    }
    const asset = await ownedImage(tx, u.id, design.avatarId);
    if (
      design.order.length &&
      (await tx.product.count({ where: { storeId: row.id, id: { in: design.order } } })) !==
        design.order.length
    )
      throw new HttpError(422, 'Product ordering must refer to your own collection');
    if (action === 'publish') {
      await tx.creatorProfile.update({
        where: { id: row.creatorId },
        data: {
          username: design.username,
          displayName: design.displayName,
          bio: design.bio,
          socials: design.socials,
          avatarKey: asset?.key ?? null,
        },
      });
    }
    await tx.store.update({
      where: { id: row.id },
      data: {
        draftConfig: design,
        ...(action === 'publish'
          ? {
              publishedConfig: design,
              publishedRevision: row.revision,
              publishedAt: new Date(),
              published: true,
              name: design.name,
              theme: design.theme,
              layout: design.layout,
            }
          : {}),
      },
    });
    return { revision: row.revision, ...(action === 'restore' ? { draft: design } : {}) };
  });
}
export function draftRoutes(x: Context) {
  const r = Router();
  r.get('/studio/store/editor', (_q, s) => {
    const { store, profile } = studio(s.locals.actor);
    s.json({
      ...snapshots(store, profile),
      revision: store.revision,
      published: store.published,
      publishedRevision: store.publishedRevision,
      username: profile.username,
    });
  });
  r.patch('/studio/store/draft', async (q, s) => {
    const a = z.strictObject({ revision, config: designSchema }).parse(q.body);
    s.json(await changeDraft(x, s.locals.actor, a.revision, 'save', a.config));
  });
  for (const action of ['publish', 'restore', 'unpublish'] as const)
    r.post('/studio/store/' + (action === 'restore' ? 'discard' : action), async (q, s) => {
      const a = z.strictObject({ revision }).parse(q.body);
      s.json(await changeDraft(x, s.locals.actor, a.revision, action));
    });
  return r;
}
