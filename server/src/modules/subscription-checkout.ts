import type { Prisma } from '@prisma/client';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { Actor, Context } from '../context.js';
import { hash, HttpError, seal, unseal } from '../lib.js';
import { effectiveStatus, endOfTerm } from '../subscription-state.js';
import { ipaySubscriptions, type TermEvidence } from '../providers/subscription.js';
import type { Notice } from '../providers/payment.js';
export const gateway = (x: Context) => x.billing ?? ipaySubscriptions;
export function eligibleCreator(u: Actor) {
  if (!u.verifiedAt) throw new HttpError(403, 'Verify your email before continuing');
  if (u.profile?.subscription?.access === 'PAUSED' || u.profile?.store?.suspended)
    throw new HttpError(403, 'Creator access is paused. Contact STELLO support.');
}
export function subscriptionId(u: Actor) {
  eligibleCreator(u);
  if (!u.profile?.subscription) throw new HttpError(409, 'Complete your creator profile first');
  return u.profile.subscription.id;
}
export async function lockSubscription(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "PlatformSubscription" WHERE id=${id}::uuid FOR UPDATE`;
  return tx.platformSubscription.findUniqueOrThrow({ where: { id }, include: { plan: true } });
}
export async function startTerm(x: Context, u: Actor, planId: string, retry: boolean) {
  const id = subscriptionId(u),
    g = gateway(x),
    beneficiary = g.merchant;
  if (!g.enabled || !beneficiary || !g.methods.length)
    throw new HttpError(503, 'Subscription checkout is not enabled. No new payment was initiated.');
  const reserved = await x.db.$transaction(async (tx) => {
    const sub = await lockSubscription(tx, id);
    if (sub.planId !== planId || !sub.plan)
      throw new HttpError(409, 'Review and confirm the selected plan again');
    if (effectiveStatus(sub) === 'ACTIVE') throw new HttpError(409, 'This period is already paid');
    const last = await tx.subscriptionPayment.findFirst({
      where: { subscriptionId: id },
      orderBy: { createdAt: 'desc' },
    });
    if (
      await tx.subscriptionPayment.findFirst({
        where: { subscriptionId: id, held: true },
        select: { id: true },
      })
    )
      throw new HttpError(409, 'Payment needs review. Do not pay again. Contact STELLO support.');
    if (last && (last.status === 'CREATED' || last.status === 'PENDING'))
      return { payment: last, create: false };
    if (retry && sub.status !== 'PAYMENT_FAILED')
      throw new HttpError(409, 'There is no failed payment to retry');
    if (!sub.plan.available)
      throw new HttpError(409, 'This offer is no longer available. Select an available plan.');
    const payment = await tx.subscriptionPayment.create({
      data: {
        subscriptionId: id,
        planId,
        provider: g.name,
        beneficiary,
        amount: sub.plan.amount,
        interval: sub.plan.interval,
      },
    });
    await tx.platformSubscription.update({
      where: { id },
      data: { status: 'PENDING_PAYMENT', provider: g.name },
    });
    return { payment, create: true };
  });
  const p = reserved.payment,
    returnUrl = x.c.APP_ORIGIN + '/onboarding?payment=return';
  if (!reserved.create) {
    const url = p.sealedCheckout ? unseal<string>(x.c.APP_KEY, p.sealedCheckout) : null;
    return { checkoutUrl: url && g.trustedCheckout(url) ? url : null };
  }
  // Never retry an ambiguous external create. A second browser/tab resumes the one reserved attempt.
  try {
    const session = await g.createCheckout({
      purpose: 'platform-subscription',
      attemptId: p.id,
      planId,
      subscriptionId: id,
      amount: p.amount,
      currency: 'TND',
      beneficiary,
      email: u.email,
      returnUrl,
    });
    if (!session.reference || session.reference.length > 200 || !g.trustedCheckout(session.url))
      throw Error('Untrusted checkout');
    await x.db.subscriptionPayment.update({
      where: { id: p.id },
      data: {
        reference: session.reference,
        status: 'PENDING',
        sealedCheckout: seal(x.c.APP_KEY, session.url),
      },
    });
    return { checkoutUrl: session.url };
  } catch {
    return { checkoutUrl: null };
  }
}
export async function applyTerm(x: Context, n: Notice, v: TermEvidence, digest: string) {
  const g = gateway(x);
  return x.db.$transaction(async (tx) => {
    const match = await tx.subscriptionPayment.findUnique({
      where: { provider_reference: { provider: g.name, reference: n.reference } },
      select: { id: true, subscriptionId: true },
    });
    if (!match) throw new HttpError(503, 'Unbound subscription reference; retry later');
    const sub = await lockSubscription(tx, match.subscriptionId);
    const p = await tx.subscriptionPayment.findUniqueOrThrow({ where: { id: match.id } });
    const key = { provider: g.name, eventId: n.eventId };
    const seen = await tx.subscriptionEvent.findUnique({ where: { provider_eventId: key } });
    if (seen && (seen.bodyHash !== digest || seen.paymentId !== p.id))
      throw new HttpError(409, 'Notification fingerprint changed');
    if (seen && seen.result !== 'pending') return 'duplicate';
    async function record(result: string) {
      await tx.subscriptionEvent.upsert({
        where: { provider_eventId: key },
        create: { ...key, paymentId: p.id, bodyHash: digest, result },
        update: { result },
      });
      return result;
    }
    if (
      v.purpose !== 'platform-subscription' ||
      v.reference !== n.reference ||
      v.attemptId !== p.id ||
      v.subscriptionId !== sub.id ||
      v.planId !== p.planId ||
      v.amount !== p.amount ||
      v.currency !== p.currency ||
      v.beneficiary !== p.beneficiary
    ) {
      await tx.subscriptionPayment.update({ where: { id: p.id }, data: { held: true } });
      return record('mismatch');
    }
    if (p.held) return record('held');
    if (p.status === 'SUCCEEDED') return record('already_final');
    if (p.status === 'FAILED' || p.status === 'EXPIRED') {
      // A contradictory later capture cannot safely extend access (there may already be a retry).
      if (v.state === 'captured') {
        await tx.subscriptionPayment.update({ where: { id: p.id }, data: { held: true } });
        return record('held');
      }
      return record('already_final');
    }
    if (v.state === 'pending') return record('pending');
    if (sub.planId !== p.planId || sub.status !== 'PENDING_PAYMENT')
      throw new HttpError(409, 'Subscription changed; review required');
    const now = new Date();
    if (v.state === 'failed' || v.state === 'expired') {
      await tx.subscriptionPayment.update({
        where: { id: p.id },
        data: {
          status: v.state === 'expired' ? 'EXPIRED' : 'FAILED',
          verifiedAt: now,
          sealedCheckout: null,
        },
      });
      await tx.platformSubscription.update({
        where: { id: sub.id },
        data: { status: 'PAYMENT_FAILED', lastFailedAt: now },
      });
      return record('not_paid');
    }
    if (v.state !== 'captured') throw new HttpError(422, 'Unknown verification state');
    await tx.subscriptionPayment.update({
      where: { id: p.id },
      data: { status: 'SUCCEEDED', verifiedAt: now, sealedCheckout: null },
    });
    await tx.platformSubscription.update({
      where: { id: sub.id },
      data: {
        status: 'ACTIVE',
        startedAt: sub.startedAt ?? now,
        completedAt: sub.completedAt ?? now,
        lastSuccessfulAt: now,
        paidThrough: endOfTerm(now, p.interval),
        nextBillingAt: null,
      },
    });
    return record('activated');
  });
}
const notice = z.strictObject({
  eventId: z.string().min(1).max(200),
  reference: z.string().min(1).max(200),
});
export const subscriptionWebhook =
  (x: Context): RequestHandler =>
  async (q, s) => {
    const g = gateway(x);
    if (!g.enabled) throw new HttpError(503, 'Subscription integration disabled');
    if (!Buffer.isBuffer(q.body) || !q.body.length)
      throw new HttpError(400, 'Expected raw notification');
    let n: Notice;
    try {
      n = notice.parse(await g.verifyWebhook(q.body, q.headers));
    } catch {
      throw new HttpError(401, 'Invalid subscription notification');
    }
    const digest = hash(q.body),
      seen = await x.db.subscriptionEvent.findUnique({
        where: { provider_eventId: { provider: g.name, eventId: n.eventId } },
      });
    if (seen) {
      if (seen.bodyHash !== digest) throw new HttpError(409, 'Notification fingerprint changed');
      if (seen.result !== 'pending') {
        s.json({ result: 'duplicate' });
        return;
      }
    }
    let evidence: TermEvidence;
    try {
      evidence = await g.getTransactionStatus(n.reference);
    } catch {
      throw new HttpError(503, 'Provider verification unavailable; retry later');
    }
    s.json({ result: await applyTerm(x, n, evidence, digest) });
  };
export async function maintainSubscriptions(x: Context) {
  const now = new Date();
  await x.db.platformSubscription.updateMany({
    where: { status: 'ACTIVE', paidThrough: { lte: now } },
    data: { status: 'EXPIRED' },
  });
  const g = gateway(x);
  if (!g.enabled) return;
  const stale = await x.db.subscriptionPayment.findMany({
    where: {
      provider: g.name,
      status: 'PENDING',
      held: false,
      reference: { not: null },
      updatedAt: { lt: new Date(+now - 60000) },
    },
    orderBy: { updatedAt: 'asc' },
    take: 20,
  });
  for (const p of stale) {
    const claim = await x.db.subscriptionPayment.updateMany({
      where: { id: p.id, status: 'PENDING', updatedAt: p.updatedAt },
      data: { updatedAt: now },
    });
    if (!claim.count) continue;
    try {
      const v = await g.getTransactionStatus(p.reference!);
      const digest = hash(JSON.stringify(v));
      await applyTerm(
        x,
        { reference: p.reference!, eventId: 'lookup:' + p.id + ':' + digest },
        v,
        digest,
      );
    } catch {
      /* A transient lookup never creates a second charge. Later cycles retry. */
    }
  }
}
