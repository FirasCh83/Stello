import { hash } from '../lib.js';
import type { Context } from '../context.js';
import { applyVerified } from './commerce.js';
/** Lost notification recovery. Never reconstruct an unknown remote checkout or infer an expiry. */
export async function reconcilePayments(x: Context, cutoff = new Date(Date.now() - 60000)) {
  if (!x.pay.enabled) return { checked: 0, unavailable: 0 };
  const pending = await x.db.payment.findMany({
    where: {
      provider: x.pay.name,
      status: 'PENDING',
      events: { none: { result: 'MISMATCH' } },
      reference: { not: null },
      updatedAt: { lte: cutoff },
    },
    orderBy: { updatedAt: 'asc' },
    take: 20,
    select: { id: true, reference: true, updatedAt: true },
  });
  let checked = 0,
    unavailable = 0;
  for (const p of pending) {
    const claim = await x.db.payment.updateMany({
      where: { id: p.id, status: 'PENDING', updatedAt: p.updatedAt },
      data: { updatedAt: new Date() },
    });
    if (!claim.count || !p.reference) continue;
    try {
      const evidence = await x.pay.getTransactionStatus(p.reference);
      checked++;
      if (evidence.state === 'pending') continue;
      const digest = hash(JSON.stringify(evidence));
      await applyVerified(
        x,
        { eventId: `lookup:${p.id}:${digest}`, reference: p.reference },
        evidence,
        digest,
      );
    } catch {
      unavailable++;
    }
  }
  return { checked, unavailable };
}
