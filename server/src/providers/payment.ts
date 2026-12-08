// Internal domain evidence, NOT a representation of an iPay request or webhook.
export interface Attempt {
  attemptId: string;
  orderId: string;
  amount: number;
  currency: 'TND';
  beneficiary: string;
  returnUrl: string;
  customer: { name: string; email: string };
  productId: string;
}
export interface Notice {
  eventId: string;
  reference: string;
}
export interface Evidence {
  reference: string;
  attemptId: string;
  orderId: string;
  beneficiary: string;
  amount: number;
  currency: string;
  state: 'pending' | 'captured' | 'failed' | 'expired';
}
export interface PaymentProvider {
  readonly name: string;
  readonly enabled: boolean;
  beneficiary(storeId: string): string | null;
  createCheckout(request: Attempt): Promise<{ reference: string; url: string }>;
  trustedCheckout(url: string): boolean;
  verifyWebhook(
    raw: Buffer,
    headers: Readonly<Record<string, string | string[] | undefined>>,
  ): Promise<Notice>;
  getTransactionStatus(ref: string): Promise<Evidence>;
}
