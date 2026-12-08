import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { role, type Actor, type Context } from '../context.js';
import { display, id, HttpError, username } from '../lib.js';
import { baseDesign, profileInput, designSchema } from '../shared/store-design.js';
import { effectiveStatus, onboardingState } from '../subscription-state.js';
import {
  eligibleCreator,
  gateway,
  lockSubscription,
  startTerm,
  subscriptionId,
} from './subscription-checkout.js';
import { ownedImage } from './store-images.js';
export const saveProfile =
  (x: Context): RequestHandler =>
  async (q, s) => {
    const u: Actor = s.locals.actor;
    eligibleCreator(u);
    const { fullName, ...a } = profileInput
      .extend({ fullName: z.string().trim().min(2).max(100).optional() })
      .parse(q.body);
    if (!u.fullName && !fullName && !u.profile)
      throw new HttpError(422, 'Enter your full name to finish account setup.');
    const config = baseDesign(a);
    await x.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${u.id}::uuid FOR UPDATE`;
      if (fullName && !u.fullName) await tx.user.update({ where: { id: u.id }, data: { fullName } });
      const p = await tx.creatorProfile.findUnique({
        where: { userId: u.id },
        include: { store: true, subscription: true },
      });
      const img = await ownedImage(tx, u.id, a.avatarId);
      const data = {
        username: a.username,
        displayName: a.displayName,
        bio: a.bio,
        socials: a.socials,
        avatarKey: img?.key ?? null,
      };
      const store = { name: a.name, theme: a.theme, layout: a.layout, draftConfig: config };
      if (!p) {
        await tx.creatorProfile.create({
          data: { ...data, userId: u.id, store: { create: store }, subscription: { create: {} } },
        });
        return;
      }
      const sub = p.subscription && (await lockSubscription(tx, p.subscription.id));
      if (
        !sub ||
        sub.completedAt ||
        sub.status === 'PENDING_PAYMENT' ||
        p.store?.publishedRevision != null
      )
        throw new HttpError(
          409,
          'Your setup profile is locked. Use the store editor after activation.',
        );
      await tx.creatorProfile.update({ where: { id: p.id }, data });
      await tx.store.update({
        where: { creatorId: p.id },
        data: { ...store, revision: { increment: 1 } },
      });
    });
    s.status(q.method === 'POST' ? 201 : 200).json({ ok: true });
  };
const offer = z.strictObject({
  name: display,
  amount: z.number().int().min(1).max(1000000000),
  interval: z.enum(['MONTH', 'YEAR']),
  features: z.array(z.string().trim().min(1).max(140)).min(1).max(16),
  conditions: z.string().trim().min(5).max(1500),
  available: z.boolean(),
});
const paymentFields = {
  id: true,
  amount: true,
  currency: true,
  provider: true,
  status: true,
  held: true,
  createdAt: true,
  verifiedAt: true,
  plan: { select: { name: true } },
} as const;
export function memberships(x: Context) {
  const r = Router();
  r.use(['/onboarding', '/subscription'], role(x, ['CREATOR']));
  const state: RequestHandler = async (_q, s) => {
    const u: Actor = s.locals.actor,
      g = gateway(x),
      p = u.profile;
    const sub =
      p?.subscription &&
      (await x.db.platformSubscription.findUniqueOrThrow({
        where: { id: p.subscription.id },
        include: {
          plan: true,
          payments: { take: 30, orderBy: { createdAt: 'desc' }, select: paymentFields },
        },
      }));
    const held = sub
      ? await x.db.subscriptionPayment.findFirst({
          where: { subscriptionId: sub.id, held: true },
          select: { id: true },
        })
      : null;
    const phase = onboardingState({
      verifiedAt: u.verifiedAt,
      profile: p && { subscription: sub ?? null },
    });
    s.json({
      phase,
      fullName: u.fullName,
      email: u.email,
      paused: p?.subscription?.access === 'PAUSED' || !!p?.store?.suspended,
      profileLocked:
        !!sub?.completedAt || p?.store?.publishedRevision != null || sub?.status === 'PENDING_PAYMENT',
      profile: p?.store
        ? {
            name: p.store.name,
            displayName: p.displayName,
            username: p.username,
            bio: p.bio,
            socials: p.socials,
            theme: p.store.theme,
            layout: p.store.layout,
            avatarId: p.store.draftConfig
              ? designSchema.parse(p.store.draftConfig).avatarId
              : p.avatarKey
                ? p.id
                : null,
          }
        : null,
      subscription: sub
        ? {
            id: sub.id,
            plan: sub.plan,
            status: effectiveStatus(sub),
            heldPaymentId: held?.id ?? null,
            provider: sub.provider,
            startedAt: sub.startedAt,
            paidThrough: sub.paidThrough,
            nextBillingAt: sub.nextBillingAt,
            cancelledAt: sub.cancelledAt,
            completedAt: sub.completedAt,
            lastSuccessfulAt: sub.lastSuccessfulAt,
            lastFailedAt: sub.lastFailedAt,
            payments: sub.payments,
          }
        : null,
      checkout: {
        available: g.enabled && !!g.merchant && g.methods.length > 0,
        methods: g.methods,
        provider: g.name,
      },
    });
  };
  r.get('/subscription/payments', async (q, s) => {
    const sid = subscriptionId(s.locals.actor);
    const page = z.coerce.number().int().min(1).max(100000).default(1).parse(q.query.page);
    s.json(
      await x.db.subscriptionPayment.findMany({
        where: { subscriptionId: sid },
        select: paymentFields,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * 30,
        take: 30,
      }),
    );
  });
  r.get('/onboarding', state);
  r.get('/subscription', state);
  r.get('/onboarding/username', async (q, s) => {
    const name = username.parse(q.query.username);
    const match = await x.db.creatorProfile.findUnique({
      where: { username: name },
      select: { userId: true },
    });
    s.json({ available: !match || match.userId === s.locals.actor.id });
  });
  r.patch('/onboarding/profile', saveProfile(x));
  r.get('/onboarding/plans', async (_q, s) => {
    s.json(
      await x.db.subscriptionPlan.findMany({
        where: { available: true },
        orderBy: [{ amount: 'asc' }, { id: 'asc' }],
      }),
    );
  });
  r.post('/onboarding/plan', async (q, s) => {
    const { planId } = z.strictObject({ planId: id }).parse(q.body);
    const sid = subscriptionId(s.locals.actor);
    await x.db.$transaction(async (tx) => {
      const sub = await lockSubscription(tx, sid);
      if (sub.status === 'PENDING_PAYMENT' || effectiveStatus(sub) === 'ACTIVE')
        throw new HttpError(409, 'A paid or pending period cannot be changed');
      if (
        await tx.subscriptionPayment.findFirst({
          where: { subscriptionId: sid, held: true },
          select: { id: true },
        })
      )
        throw new HttpError(409, 'Payment is under review. Contact STELLO support.');
      const plan = await tx.subscriptionPlan.findFirst({ where: { id: planId, available: true } });
      if (!plan) throw new HttpError(409, 'This plan is no longer available');
      await tx.platformSubscription.update({
        where: { id: sid },
        data: { planId, interval: plan.interval, amount: plan.amount, status: 'INCOMPLETE' },
      });
    });
    s.json({ ok: true });
  });
  for (const action of ['checkout', 'retry'])
    r.post('/subscription/' + action, async (q, s) => {
      const a = z.strictObject({ planId: id, acceptTerms: z.literal(true) }).parse(q.body);
      s.json(await startTerm(x, s.locals.actor, a.planId, action === 'retry'));
    });
  r.use('/admin/plans', role(x, ['ADMIN']));
  r.get('/admin/plans', async (_q, s) => {
    s.json(await x.db.subscriptionPlan.findMany({ orderBy: { createdAt: 'desc' } }));
  });
  r.post('/admin/plans', async (q, s) => {
    const data = offer.parse(q.body);
    const p = await x.db.$transaction(async (tx) => {
      const p = await tx.subscriptionPlan.create({ data });
      await tx.auditLog.create({
        data: { actorId: s.locals.actor.id, action: 'CREATE_PLAN', target: p.id },
      });
      return p;
    });
    s.status(201).json(p);
  });
  r.patch('/admin/plans/:id', async (q, s) => {
    const target = id.parse(q.params.id),
      data = z.strictObject({ available: z.boolean() }).parse(q.body);
    await x.db.$transaction([
      x.db.subscriptionPlan.update({ where: { id: target }, data }),
      x.db.auditLog.create({
        data: {
          actorId: s.locals.actor.id,
          action: data.available ? 'OFFER_PLAN' : 'RETIRE_PLAN',
          target,
        },
      }),
    ]);
    s.json({ ok: true });
  });
  return r;
}
