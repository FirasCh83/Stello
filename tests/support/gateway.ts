import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PaymentProvider, Evidence, Attempt } from '../../server/src/providers/payment.js';
// Isolated contract double. It knows NOTHING about iPay wire formats. Not imported by server or client builds.
export function testGateway(base = 'http://127.0.0.1:1') {
  if (process.env.NODE_ENV !== 'test') throw Error('Test environment only');
  const key = randomBytes(32);
  const records = new Map<string, { a: Attempt; e: Evidence }>();
  const sign = (body: string) => createHmac('sha256', key).update(body).digest('hex');
  const pay: PaymentProvider = {
    name: 'contract-test',
    enabled: true,
    beneficiary: (id) => 'test-store:' + id,
    trustedCheckout: (url) => new URL(url).origin === base,
    async createCheckout(a) {
      const ref = 'test-' + a.attemptId;
      records.set(ref, {
        a,
        e: {
          reference: ref,
          attemptId: a.attemptId,
          orderId: a.orderId,
          beneficiary: a.beneficiary,
          amount: a.amount,
          currency: a.currency,
          state: 'pending',
        },
      });
      return { reference: ref, url: `${base}/checkout/${ref}` };
    },
    async verifyWebhook(raw, h) {
      const sig = h['x-contract-test-signature'];
      if (
        typeof sig !== 'string' ||
        !/^[a-f0-9]{64}$/.test(sig) ||
        !timingSafeEqual(Buffer.from(sign(raw.toString())), Buffer.from(sig))
      )
        throw Error();
      return JSON.parse(raw.toString());
    },
    async getTransactionStatus(ref) {
      const rec = records.get(ref);
      if (!rec) throw Error('No such test transaction');
      return { ...rec.e };
    },
  };
  return { pay, records, sign };
}
