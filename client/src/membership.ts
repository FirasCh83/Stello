import type { User } from './lib';
import type { Design } from './design';
export type Offer = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  interval: 'MONTH' | 'YEAR';
  features: string[];
  conditions: string;
  available: boolean;
};
export type Charge = {
  id: string;
  provider: string;
  amount: number;
  status: string;
  held: boolean;
  createdAt: string;
  verifiedAt: string | null;
  plan: { name: string };
};
export type Membership = {
  phase: User['onboarding'];
  fullName: string | null;
  email: string;
  paused: boolean;
  profileLocked: boolean;
  profile: Pick<
    Design,
    'name' | 'displayName' | 'username' | 'bio' | 'socials' | 'theme' | 'layout' | 'avatarId'
  > | null;
  subscription: {
    id: string;
    status: string;
    heldPaymentId: string | null;
    plan: Offer | null;
    completedAt: string | null;
    startedAt: string | null;
    paidThrough: string | null;
    nextBillingAt: string | null;
    lastSuccessfulAt: string | null;
    lastFailedAt: string | null;
    cancelledAt: string | null;
    provider: string | null;
    payments: Charge[];
  } | null;
  checkout: { available: boolean; provider: string; methods: string[] };
};
export const period = (p: Offer) => (p.interval === 'MONTH' ? 'month' : 'year');
export const rate = (p: Offer) =>
  p.interval === 'YEAR'
    ? `Approximately ${(Math.round(p.amount / 12) / 1000).toFixed(3)} TND per month, billed yearly.`
    : null;
export const date = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString(undefined, { dateStyle: 'medium' }) : 'Not scheduled';
