import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import type { Context } from '../context.js';
import { hash, HttpError, readTicket, ticket } from '../lib.js';
export function delivery(x: Context) {
  const r = Router();
  r.post('/delivery', async (q, s) => {
    const { token } = z.strictObject({ token: z.string().length(43) }).parse(q.body);
    const e = await x.db.entitlement.findFirst({
      where: { tokenHash: hash(token), revokedAt: null, item: { order: { status: 'PAID' } } },
      select: { id: true, item: { select: { title: true, file: { select: { scanned: true } } } } },
    });
    if (!e || (x.c.NODE_ENV === 'production' && !e.item.file.scanned))
      throw new HttpError(403, 'Download access is invalid or revoked');
    const exp = Date.now() + 60000;
    s.json({
      title: e.item.title,
      url: `/api/download/${ticket(x.c.APP_KEY, e.id, exp)}`,
      expiresAt: new Date(exp),
    });
  });
  r.get('/download/:ticket', async (q, s) => {
    const eid = readTicket(x.c.APP_KEY, String(q.params.ticket));
    const e = await x.db.entitlement.findFirst({
      where: { id: eid, revokedAt: null, item: { order: { status: 'PAID' } } },
      include: { item: { include: { file: true } } },
    });
    if (!e || (x.c.NODE_ENV === 'production' && !e.item.file.scanned))
      throw new HttpError(403, 'Download no longer available');
    const f = e.item.file,
      input = await x.storage.read(f.key);
    await x.db.downloadEvent.create({ data: { entitlementId: e.id } });
    s.attachment(f.filename).type(f.mime);
    s.set('Content-Security-Policy', "default-src 'none'; sandbox");
    await pipeline(input, s);
  });
  return r;
}
