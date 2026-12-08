import type { RequestHandler } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import type { Context } from '../context.js';
import { email, hash, HttpError, id, money, token } from '../lib.js';
import { listed } from './catalog.js';
import { queue } from '../providers/email.js';
import type { Evidence, Notice } from '../providers/payment.js';
const receiptCookie = (id: string) => `receipt_${id}`;
export function checkout(x: Context) {
  const r = Router();
  r.post('/checkout', async (q, s) => {
    const a = z
      .strictObject({ productId: id, name: z.string().trim().min(2).max(100), email })
      .parse(q.body);
    const raw = token();
    const made = await x.db.$transaction(
      async (tx) => {
        const p = await tx.product.findFirst({
          where: { id: a.productId, ...listed },
          include: { files: { orderBy: { createdAt: 'desc' }, take: 1 } },
        });
        if (!p || !p.files[0] || (x.c.NODE_ENV === 'production' && !p.files[0].scanned))
          throw new HttpError(404, 'Product unavailable');
        const beneficiary = x.pay.beneficiary(p.storeId);
        if (!beneficiary || !x.pay.enabled)
          throw new HttpError(503, 'Checkout is not enabled. No payment was taken.');
        const order = await tx.order.create({
          data: {
            storeId: p.storeId,
            buyerName: a.name,
            buyerEmail: a.email,
            amount: p.price,
            receiptHash: hash(raw),
            items: {
              create: { title: p.title, amount: p.price, productId: p.id, fileId: p.files[0].id },
            },
            payments: { create: { provider: x.pay.name, amount: p.price, beneficiary } },
          },
          include: { payments: true },
        });
        return { order, beneficiary, pid: p.id };
      },
      { isolationLevel: 'Serializable' },
    );
    const { order, beneficiary, pid } = made,
      p = order.payments[0];
    s.cookie(receiptCookie(order.id), raw, {
      httpOnly: true,
      sameSite: 'lax',
      secure: x.c.NODE_ENV === 'production',
      path: `/api/receipts/${order.id}`,
      maxAge: 86400000,
    });
    const returnUrl = `${x.c.APP_ORIGIN}/receipt/${order.id}`;
    let target = returnUrl;
    try {
      const session = await x.pay.createCheckout({
        attemptId: p.id,
        orderId: order.id,
        amount: order.amount,
        currency: 'TND',
        beneficiary,
        returnUrl,
        customer: { name: a.name, email: a.email },
        productId: pid,
      });
      if (!x.pay.trustedCheckout(session.url) || !session.reference) throw Error('Untrusted checkout');
      await x.db.payment.update({
        where: { id: p.id },
        data: { reference: session.reference, status: 'PENDING' },
      });
      target = session.url;
    } catch {
      /* Ambiguous timeout: never recreate/capture. Return the pending receipt for reconciliation. */
    }
    s.status(201).json({ orderId: order.id, checkoutUrl: target });
  });
  r.get('/receipts/:id', async (q, s) => {
    const oid = id.parse(q.params.id),
      raw = q.cookies[receiptCookie(oid)];
    if (typeof raw !== 'string') throw new HttpError(404, 'Receipt unavailable in this browser');
    const o = await x.db.order.findFirst({
      where: { id: oid, receiptHash: hash(raw) },
      select: {
        id: true,
        status: true,
        amount: true,
        currency: true,
        items: { select: { title: true } },
      },
    });
    if (!o) throw new HttpError(404, 'Receipt not found');
    s.json(o);
  });
  return r;
}
export async function applyVerified(x: Context, n: Notice, v: Evidence, digest: string) {
  return x.db.$transaction(async (tx) => {
    const matched = await tx.payment.findUnique({
      where: { provider_reference: { provider: x.pay.name, reference: n.reference } },
      select: { id: true },
    });
    if (!matched) throw new HttpError(503, 'Unmatched provider reference; retry later');
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${matched.id}::uuid FOR UPDATE`;
    const seen = await tx.webhookEvent.findUnique({
      where: { provider_eventId: { provider: x.pay.name, eventId: n.eventId } },
    });
    if (seen) {
      if (seen.bodyHash !== digest) throw new HttpError(409, 'Event fingerprint changed');
      if (seen.result !== 'PENDING') return 'duplicate';
    }
    const p = await tx.payment.findUniqueOrThrow({
      where: { id: matched.id },
      include: {
        order: {
          include: {
            items: true,
            store: { select: { creator: { select: { user: { select: { email: true } } } } } },
          },
        },
      },
    });
    const event = (result: string) =>
      seen
        ? tx.webhookEvent.update({ where: { id: seen.id }, data: { result } })
        : tx.webhookEvent.create({
            data: {
              provider: x.pay.name,
              eventId: n.eventId,
              paymentId: p.id,
              bodyHash: digest,
              result,
            },
          });
    if (
      v.reference !== n.reference ||
      v.attemptId !== p.id ||
      v.orderId !== p.orderId ||
      v.currency !== p.currency ||
      v.amount !== p.amount ||
      v.amount !== p.order.amount ||
      v.beneficiary !== p.beneficiary
    ) {
      await event('MISMATCH');
      return 'mismatch';
    }
    if (p.status === 'SUCCEEDED' || p.status === 'REFUNDED') {
      await event('ALREADY_FINAL');
      return 'ignored';
    }
    if (
      await tx.webhookEvent.findFirst({
        where: { paymentId: p.id, result: 'MISMATCH' },
        select: { id: true },
      })
    ) {
      await event('HELD_FOR_REVIEW');
      return 'held';
    }
    if (v.state === 'pending') {
      await event('PENDING');
      return 'pending';
    }
    if (v.state === 'failed' || v.state === 'expired') {
      await tx.payment.update({
        where: { id: p.id },
        data: { status: v.state === 'expired' ? 'EXPIRED' : 'FAILED' },
      });
      await tx.order.updateMany({
        where: { id: p.orderId, status: 'PENDING' },
        data: { status: v.state === 'expired' ? 'CANCELLED' : 'FAILED' },
      });
      await event('NOT_PAID');
      return 'not_paid';
    }
    if (v.state !== 'captured') throw new HttpError(422, 'Unknown provider state');
    await tx.payment.update({ where: { id: p.id }, data: { status: 'SUCCEEDED' } });
    await tx.order.update({ where: { id: p.orderId }, data: { status: 'PAID' } });
    await tx.creatorSale.create({ data: { orderId: p.orderId, paymentId: p.id, gross: p.amount } });
    await queue(tx, x.c, {
      kind: 'PURCHASE',
      to: p.order.buyerEmail,
      body: `Your payment of ${money(p.amount)} is confirmed. Order ${p.orderId}. Your private download follows in a separate email.`,
    });
    for (const item of p.order.items) {
      const raw = token();
      await tx.entitlement.create({ data: { itemId: item.id, tokenHash: hash(raw) } });
      await queue(tx, x.c, {
        kind: 'DELIVERY',
        to: p.order.buyerEmail,
        body: `Your copy of ${item.title} is ready. Keep this personal link private.`,
        link: `${x.c.APP_ORIGIN}/delivery#${raw}`,
      });
    }
    await queue(tx, x.c, {
      kind: 'SALE',
      to: p.order.store.creator.user.email,
      body: `A verified purchase of ${money(p.amount)} was recorded. Open your studio to see order ${p.orderId}.`,
      link: `${x.c.APP_ORIGIN}/studio/orders/${p.orderId}`,
    });
    await event('CAPTURED');
    return 'captured';
  });
}
export const webhook =
  (x: Context): RequestHandler =>
  async (q, s) => {
    if (!x.pay.enabled) throw new HttpError(503, 'Payment integration disabled');
    if (!Buffer.isBuffer(q.body) || !q.body.length)
      throw new HttpError(400, 'Expected a notification body');
    const digest = hash(q.body);
    let n: Notice;
    try {
      n = await x.pay.verifyWebhook(q.body, q.headers);
      n = z
        .strictObject({ eventId: z.string().min(1).max(200), reference: z.string().min(1).max(200) })
        .parse(n);
    } catch {
      await x.db.webhookEvent.createMany({
        data: [
          { provider: x.pay.name, eventId: `invalid:${digest}`, bodyHash: digest, result: 'INVALID' },
        ],
        skipDuplicates: true,
      });
      throw new HttpError(401, 'Invalid payment notification');
    }
    const existing = await x.db.webhookEvent.findUnique({
      where: { provider_eventId: { provider: x.pay.name, eventId: n.eventId } },
    });
    if (existing) {
      if (existing.bodyHash !== digest) throw new HttpError(409, 'Event fingerprint changed');
      if (existing.result !== 'PENDING') {
        s.json({ result: 'duplicate' });
        return;
      }
    }
    let evidence: Evidence;
    try {
      evidence = await x.pay.getTransactionStatus(n.reference);
    } catch {
      throw new HttpError(503, 'Provider verification unavailable; retry later');
    }
    try {
      s.json({ result: await applyVerified(x, n, evidence, digest) });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034')
        throw new HttpError(503, 'Retry notification');
      throw e;
    }
  };
