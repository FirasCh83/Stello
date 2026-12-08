import nodemailer from 'nodemailer';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { Config } from '../config.js';
import { seal, unseal } from '../lib.js';
export type Letter = {
  kind: 'VERIFY' | 'RESET' | 'PURCHASE' | 'DELIVERY' | 'SALE';
  to: string;
  body: string;
  link?: string;
};
const subjects = {
  VERIFY: 'Verify your STELLO email',
  RESET: 'Reset your STELLO password',
  PURCHASE: 'Your STELLO purchase is confirmed',
  DELIVERY: 'Your private download is ready',
  SALE: 'You made a sale on STELLO',
};
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]!,
  );
export async function queue(tx: Prisma.TransactionClient, c: Config, m: Letter) {
  await tx.mailJob.create({ data: { recipient: m.to, kind: m.kind, sealed: seal(c.APP_KEY, m) } });
}
export function mailTransport(c: Config) {
  const transport = nodemailer.createTransport({
    disableFileAccess: true,
    disableUrlAccess: true,
    host: c.SMTP_HOST,
    port: c.SMTP_PORT,
    secure: c.SMTP_PORT === 465,
    requireTLS: c.NODE_ENV === 'production' && c.SMTP_PORT !== 465,
    auth: c.SMTP_USER ? { user: c.SMTP_USER, pass: c.SMTP_PASS } : undefined,
    connectionTimeout: 8000,
    socketTimeout: 20000,
  });
  return async (m: Letter, job: string) => {
    const title = subjects[m.kind];
    await transport.sendMail({
      from: c.SMTP_FROM,
      to: m.to,
      messageId: `<${job}@stello.local>`,
      subject: title,
      text: [title, m.body, m.link].filter(Boolean).join('\n\n'),
      html: `<main style="font:16px/1.6 Arial;color:#211d31;max-width:560px;margin:auto"><p style="color:#6244bb;letter-spacing:3px"><b>STELLO</b></p><h1>${title}</h1><p>${escape(m.body)}</p>${m.link ? `<p><a href="${escape(m.link)}">${m.kind === 'DELIVERY' ? 'Access your download' : 'Open STELLO'}</a></p>` : ''}<hr><small>Your content. Your audience. Your business.</small></main>`,
    });
  };
}
export async function flushMail(
  db: PrismaClient,
  c: Config,
  send: (m: Letter, id: string) => Promise<void>,
) {
  const now = new Date();
  const rows = await db.mailJob.findMany({
    where: { sentAt: null, availableAt: { lte: now }, attempts: { lt: 10 } },
    orderBy: { createdAt: 'asc' },
    take: 12,
  });
  for (const r of rows) {
    const claim = await db.mailJob.updateMany({
      where: { id: r.id, sentAt: null, availableAt: { lte: now } },
      data: { availableAt: new Date(Date.now() + 120000), attempts: { increment: 1 } },
    });
    if (!claim.count) continue;
    try {
      await send(unseal<Letter>(c.APP_KEY, r.sealed), r.id);
      await db.mailJob.update({ where: { id: r.id }, data: { sentAt: new Date(), sealed: '' } });
    } catch {
      await db.mailJob.update({
        where: { id: r.id },
        data: { availableAt: new Date(Date.now() + Math.min(3600, 2 ** (r.attempts + 1) * 15) * 1000) },
      });
    }
  }
}
