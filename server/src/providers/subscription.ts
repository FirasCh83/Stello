import type { Notice } from './payment.js';
import { HttpError } from '../lib.js';
// Internal contract for a single, explicitly purchased period. Not an iPay API specification.
export type TermRequest = {
  purpose: 'platform-subscription';
  attemptId: string;
  subscriptionId: string;
  planId: string;
  amount: number;
  currency: 'TND';
  beneficiary: string;
  returnUrl: string;
  email: string;
};
export type TermEvidence = Pick<
  TermRequest,
  'purpose' | 'attemptId' | 'subscriptionId' | 'planId' | 'amount' | 'beneficiary'
> & { reference: string; currency: string; state: 'pending' | 'captured' | 'failed' | 'expired' };
export interface SubscriptionGateway {
  readonly name: string;
  readonly enabled: boolean;
  readonly merchant: string | null;
  readonly methods: readonly string[];
  createCheckout(a: TermRequest): Promise<{ reference: string; url: string }>;
  trustedCheckout(url: string): boolean;
  verifyWebhook(
    raw: Buffer,
    headers: Readonly<Record<string, string | string[] | undefined>>,
  ): Promise<Notice>;
  getTransactionStatus(reference: string): Promise<TermEvidence>;
}
const disabled = async (): Promise<never> => {
  throw new HttpError(503, 'Subscription checkout is not enabled. No payment was taken.');
};
export const ipaySubscriptions: SubscriptionGateway = {
  name: 'ipay',
  enabled: false,
  merchant: null,
  methods: [],
  trustedCheckout: () => false,
  createCheckout: disabled,
  verifyWebhook: disabled,
  getTransactionStatus: disabled,
};
