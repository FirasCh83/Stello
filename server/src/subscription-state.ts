import type { BillingInterval, PlatformSubscription } from '@prisma/client';
// No parallel, editable 'completed' flag. These states are projections of durable facts.
export function effectiveStatus(s: PlatformSubscription, now = new Date()) {
  return s.status === 'ACTIVE' && (!s.paidThrough || s.paidThrough <= now) ? 'EXPIRED' : s.status;
}
export function onboardingState(u: {
  verifiedAt: Date | null;
  profile: { subscription: PlatformSubscription | null } | null;
}) {
  if (!u.verifiedAt) return 'EMAIL_VERIFICATION_PENDING';
  if (!u.profile) return 'PROFILE_PENDING';
  const sub = u.profile.subscription;
  if (!sub?.planId) return 'PLAN_SELECTION_PENDING';
  if (sub.completedAt && effectiveStatus(sub) === 'ACTIVE') return 'COMPLETED';
  return 'PAYMENT_PENDING';
}
// Calendar periods in UTC: Jan 31 -> Feb 28/29, not March 2/3.
export function endOfTerm(start: Date, interval: BillingInterval) {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + (interval === 'MONTH' ? 1 : 12));
  const last = new Date(end);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  end.setUTCDate(Math.min(day, last.getUTCDate()));
  return end;
}
