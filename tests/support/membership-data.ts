import type { PrismaClient } from '@prisma/client';
// Test arrangement for suites exercising other domains. Still respects the database capture guard.
export const registration = (email: string, password: string) => ({
  fullName: 'Fixture Creator',
  email,
  password,
  passwordConfirmation: password,
});
export async function fixtureOffer(db: PrismaClient, name: string, available = true) {
  return db.subscriptionPlan.create({
    data: {
      name,
      amount: 10001,
      interval: 'MONTH',
      available,
      features: ['Fixture feature'],
      conditions: 'One test period only.',
    },
  });
}
export async function paidFixture(db: PrismaClient, email: string) {
  if (process.env.STELLO_DB_TEST !== '1') throw Error('Isolated tests only');
  const creator = await db.creatorProfile.findFirstOrThrow({
      where: { user: { email } },
      include: { subscription: true },
    }),
    sub = creator.subscription!;
  const plan = await fixtureOffer(db, 'Fixture ' + creator.username, false);
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.subscriptionPayment.create({
      data: {
        subscriptionId: sub.id,
        planId: plan.id,
        amount: plan.amount,
        interval: plan.interval,
        beneficiary: 'fixture',
        provider: 'fixture-only',
        status: 'SUCCEEDED',
        verifiedAt: now,
      },
    });
    await tx.platformSubscription.update({
      where: { id: sub.id },
      data: {
        planId: plan.id,
        amount: plan.amount,
        interval: plan.interval,
        status: 'ACTIVE',
        completedAt: now,
        startedAt: now,
        lastSuccessfulAt: now,
        paidThrough: new Date(Date.now() + 86400000),
      },
    });
  });
}
