import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { role, studio, type Context } from '../context.js';
import { HttpError, id } from '../lib.js';
const orderFields = {
  id: true,
  amount: true,
  currency: true,
  status: true,
  buyerName: true,
  buyerEmail: true,
  createdAt: true,
  items: { select: { title: true, amount: true } },
  payments: { select: { id: true, provider: true, status: true, amount: true, updatedAt: true } },
} as const;
const page = (p: unknown) => ({
  take: 30,
  skip: (z.coerce.number().int().min(1).max(100000).default(1).parse(p) - 1) * 30,
});
async function stats(x: Context, storeId?: string) {
  const filter = storeId ? Prisma.sql`AND o."storeId"=${storeId}::uuid` : Prisma.empty;
  const rows = await x.db.$queryRaw<
    { gross: string; sales: number }[]
  >`SELECT COALESCE(SUM(s.gross),0)::text gross,count(*)::int sales FROM "CreatorSale" s JOIN "Order" o ON o.id=s."orderId" JOIN "Payment" p ON p.id=s."paymentId" WHERE o.status='PAID' AND p.status='SUCCEEDED' ${filter}`;
  return rows[0];
}
export function dashboards(x: Context) {
  const r = Router();
  r.use('/studio', role(x, ['CREATOR']));
  r.get('/studio/overview', async (_q, s) => {
    const { store } = studio(s.locals.actor),
      where = { storeId: store.id };
    const [totals, published, recent, performance] = await Promise.all([
      stats(x, store.id),
      x.db.product.count({ where: { ...where, status: 'PUBLISHED', moderated: false } }),
      x.db.order.findMany({ where, select: orderFields, orderBy: { createdAt: 'desc' }, take: 6 }),
      x.db.$queryRaw<
        { id: string; title: string; sales: number; gross: string }[]
      >`SELECT p.id,p.title,count(s.id)::int sales,COALESCE(sum(CASE WHEN s.id IS NOT NULL THEN i.amount ELSE 0 END),0)::text gross FROM "Product" p LEFT JOIN "OrderItem" i ON i."productId"=p.id LEFT JOIN "Order" o ON o.id=i."orderId" AND o.status='PAID' LEFT JOIN "CreatorSale" s ON s."orderId"=o.id WHERE p."storeId"=${store.id}::uuid GROUP BY p.id,p.title ORDER BY count(s.id) DESC,p.title LIMIT 25`,
    ]);
    s.json({ ...totals, published, recent, performance });
  });
  r.get('/studio/orders', async (q, s) =>
    s.json(
      await x.db.order.findMany({
        where: { storeId: studio(s.locals.actor).store.id },
        orderBy: { createdAt: 'desc' },
        select: orderFields,
        ...page(q.query.page),
      }),
    ),
  );
  r.get('/studio/orders/:id', async (q, s) => {
    const o = await x.db.order.findFirst({
      where: { id: id.parse(q.params.id), storeId: studio(s.locals.actor).store.id },
      select: orderFields,
    });
    if (!o) throw new HttpError(404, 'Order not found');
    s.json(o);
  });
  r.use('/admin', role(x, ['ADMIN']));
  r.get('/admin/stats', async (_q, s) => {
    const [totals, creators, stores, orders, openReports, mailFailed] = await Promise.all([
      stats(x),
      x.db.creatorProfile.count(),
      x.db.store.count(),
      x.db.order.count(),
      x.db.report.count({ where: { status: 'OPEN' } }),
      x.db.mailJob.count({ where: { sentAt: null, attempts: { gte: 10 } } }),
    ]);
    s.json({ ...totals, creators, stores, orders, openReports, mailFailed });
  });
  r.get('/admin/list/:resource', async (q, s) => {
    const p = page(q.query.page);
    const desc = { createdAt: 'desc' } as const;
    switch (q.params.resource) {
      case 'creators':
        return s.json(
          await x.db.creatorProfile.findMany({
            ...p,
            orderBy: desc,
            select: {
              id: true,
              userId: true,
              username: true,
              displayName: true,
              user: { select: { email: true, status: true } },
              subscription: { select: { access: true } },
            },
          }),
        );
      case 'users':
        return s.json(
          await x.db.user.findMany({
            ...p,
            orderBy: desc,
            select: { id: true, email: true, role: true, status: true, createdAt: true },
          }),
        );
      case 'customers':
        return s.json(
          await x.db.order.groupBy({
            by: ['buyerEmail'],
            _count: { id: true },
            orderBy: { buyerEmail: 'asc' },
            ...p,
          }),
        );
      case 'stores':
        return s.json(
          await x.db.store.findMany({
            ...p,
            orderBy: desc,
            select: { id: true, name: true, published: true, suspended: true },
          }),
        );
      case 'products':
        return s.json(
          await x.db.product.findMany({
            ...p,
            orderBy: desc,
            select: { id: true, title: true, status: true, moderated: true, price: true },
          }),
        );
      case 'orders':
        return s.json(await x.db.order.findMany({ ...p, orderBy: desc, select: orderFields }));
      case 'payments':
        return s.json(
          await x.db.payment.findMany({
            ...p,
            orderBy: desc,
            select: {
              id: true,
              orderId: true,
              amount: true,
              currency: true,
              provider: true,
              status: true,
              createdAt: true,
            },
          }),
        );
      case 'webhooks':
        return s.json(
          await x.db.webhookEvent.findMany({
            ...p,
            orderBy: desc,
            select: {
              id: true,
              provider: true,
              eventId: true,
              result: true,
              paymentId: true,
              createdAt: true,
            },
          }),
        );
      case 'reports':
        return s.json(await x.db.report.findMany({ ...p, orderBy: desc }));
      case 'audit':
        return s.json(await x.db.auditLog.findMany({ ...p, orderBy: desc }));
      default:
        throw new HttpError(404, 'Unknown list');
    }
  });
  r.post('/admin/actions', async (q, s) => {
    const a = z
      .strictObject({
        target: id,
        action: z.enum([
          'SUSPEND_STORE',
          'REACTIVATE_STORE',
          'BLOCK_PRODUCT',
          'RELEASE_PRODUCT',
          'PAUSE_ACCESS',
          'ACTIVATE_ACCESS',
          'RESOLVE_REPORT',
          'SUSPEND_USER',
          'REACTIVATE_USER',
          'MAKE_CREATOR',
          'MAKE_CUSTOMER',
        ]),
      })
      .parse(q.body);
    await x.db.$transaction(async (tx) => {
      switch (a.action) {
        case 'SUSPEND_STORE':
        case 'REACTIVATE_STORE':
          await tx.store.update({
            where: { id: a.target },
            data: { suspended: a.action === 'SUSPEND_STORE' },
          });
          break;
        case 'BLOCK_PRODUCT':
        case 'RELEASE_PRODUCT':
          await tx.product.update({
            where: { id: a.target },
            data: {
              moderated: a.action === 'BLOCK_PRODUCT',
              ...(a.action === 'BLOCK_PRODUCT' ? { status: 'DRAFT' } : {}),
            },
          });
          break;
        case 'PAUSE_ACCESS':
        case 'ACTIVATE_ACCESS':
          await tx.platformSubscription.update({
            where: { creatorId: a.target },
            data: { access: a.action === 'PAUSE_ACCESS' ? 'PAUSED' : 'ACTIVE' },
          });
          break;
        case 'RESOLVE_REPORT':
          await tx.report.update({ where: { id: a.target }, data: { status: 'RESOLVED' } });
          break;
        case 'MAKE_CREATOR':
        case 'MAKE_CUSTOMER': {
          const u = await tx.user.findUniqueOrThrow({ where: { id: a.target } });
          if (u.role === 'ADMIN')
            throw new HttpError(403, 'Administrator accounts are managed out of band');
          await tx.user.update({
            where: { id: u.id },
            data: { role: a.action === 'MAKE_CREATOR' ? 'CREATOR' : 'CUSTOMER' },
          });
          await tx.session.deleteMany({ where: { userId: u.id } });
          break;
        }
        case 'SUSPEND_USER':
        case 'REACTIVATE_USER': {
          const u = await tx.user.findUniqueOrThrow({ where: { id: a.target } });
          if (u.role === 'ADMIN')
            throw new HttpError(403, 'Administrator accounts are managed out of band');
          await tx.user.update({
            where: { id: u.id },
            data: { status: a.action === 'SUSPEND_USER' ? 'SUSPENDED' : 'ACTIVE' },
          });
          if (a.action === 'SUSPEND_USER') await tx.session.deleteMany({ where: { userId: u.id } });
          break;
        }
      }
      await tx.auditLog.create({
        data: { actorId: s.locals.actor.id, action: a.action, target: a.target },
      });
    });
    s.json({ ok: true });
  });
  return r;
}
