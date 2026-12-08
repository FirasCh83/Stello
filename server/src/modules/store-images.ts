import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import multer from 'multer';
import type { Prisma } from '@prisma/client';
import { role, studio, type Context } from '../context.js';
import { id, HttpError } from '../lib.js';
import { image, maxUpload, scan } from '../providers/file-policy.js';
import { eligibleCreator } from './subscription-checkout.js';
export const oneFile = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: maxUpload, fields: 0, parts: 2 },
}).single('file');
export async function ownedImage(tx: Prisma.TransactionClient, userId: string, asset: string | null) {
  if (!asset) return null;
  const row = await tx.storeImage.findFirst({ where: { id: asset, userId } });
  if (!row) throw new HttpError(422, 'Choose a profile image from your account');
  return row;
}
export async function saveImage(x: Context, userId: string, f?: Express.Multer.File) {
  if (!f) throw new HttpError(422, 'Select a profile image');
  if (
    (await x.db.storeImage.count({
      where: { userId, createdAt: { gte: new Date(Date.now() - 3600000) } },
    })) >= 30
  )
    throw new HttpError(429, 'Image upload limit reached. Try later.');
  const bytes = await image(f.buffer);
  await scan(x.c, bytes);
  const key = 'avatar/' + randomUUID();
  await x.storage.put(key, bytes, 'image/webp');
  try {
    return await x.db.storeImage.create({ data: { userId, key }, select: { id: true } });
  } catch (err) {
    await x.storage.remove(key).catch(() => {});
    throw err;
  }
}
export function imageRoutes(x: Context) {
  const r = Router();
  r.use('/onboarding/images', role(x, ['CREATOR']), (q, s, n) => {
    eligibleCreator(s.locals.actor);
    if (s.locals.actor.profile?.subscription?.completedAt) studio(s.locals.actor);
    n();
  });
  r.post('/onboarding/images', oneFile, async (q, s) => {
    s.status(201).json(await saveImage(x, s.locals.actor.id, q.file));
  });
  r.get('/onboarding/images/:id', async (q, s) => {
    const row = await x.db.storeImage.findFirst({
      where: { id: id.parse(q.params.id), userId: s.locals.actor.id },
    });
    if (!row) throw new HttpError(404, 'Image not found');
    s.type('image/webp');
    await pipeline(await x.storage.read(row.key), s);
  });
  return r;
}
