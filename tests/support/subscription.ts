import { randomUUID } from 'node:crypto';
import type {
  SubscriptionGateway,
  TermEvidence,
  TermRequest,
} from '../../server/src/providers/subscription.js';
import { testGateway } from './gateway.js';
// Different records, purpose, checkout path and signing key from purchases. No runtime switch in the app.
export function termFixture(origin = 'http://127.0.0.1:1') {
  const signing = testGateway(origin);
  const records = new Map<string, { a: TermRequest; e: TermEvidence }>();
  const billing: SubscriptionGateway = {
    name: 'term-contract',
    enabled: true,
    merchant: 'test-platform-merchant',
    methods: ['Test hosted payment'],
    trustedCheckout: (url) => new URL(url).origin === origin,
    verifyWebhook: signing.pay.verifyWebhook,
    async createCheckout(a) {
      const reference = 'term-' + randomUUID();
      records.set(reference, {
        a,
        e: {
          purpose: a.purpose,
          reference,
          attemptId: a.attemptId,
          subscriptionId: a.subscriptionId,
          planId: a.planId,
          amount: a.amount,
          currency: a.currency,
          beneficiary: a.beneficiary,
          state: 'pending',
        },
      });
      return { reference, url: `${origin}/membership/${reference}` };
    },
    async getTransactionStatus(ref) {
      const p = records.get(ref);
      if (!p) throw Error('Unknown subscription attempt');
      return { ...p.e };
    },
  };
  return { billing, records, sign: signing.sign };
}
