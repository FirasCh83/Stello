import { HttpError } from '../lib.js';
import type { PaymentProvider } from './payment.js';
const blocked = (): never => {
  throw new HttpError(503, 'iPay checkout is not enabled for this store. No payment was taken.');
};
/** Deliberately not a wire client. Enable only after sandbox and merchant verification per docs/payment-integration.md. */
export const ipay: PaymentProvider = {
  name: 'ipay',
  enabled: false,
  beneficiary: () => null,
  trustedCheckout: () => false,
  createCheckout: async () => blocked(),
  verifyWebhook: async () => blocked(),
  getTransactionStatus: async () => blocked(),
};
