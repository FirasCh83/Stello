-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('INCOMPLETE', 'PENDING_PAYMENT', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED', 'PAYMENT_FAILED');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTH', 'YEAR');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "fullName" VARCHAR(100);

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "draftConfig" JSONB,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "publishedConfig" JSONB,
ADD COLUMN     "publishedRevision" INTEGER,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PlatformSubscription" ADD COLUMN     "amount" INTEGER,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "currency" CHAR(3) NOT NULL DEFAULT 'TND',
ADD COLUMN     "interval" "BillingInterval",
ADD COLUMN     "lastFailedAt" TIMESTAMP(3),
ADD COLUMN     "lastSuccessfulAt" TIMESTAMP(3),
ADD COLUMN     "nextBillingAt" TIMESTAMP(3),
ADD COLUMN     "paidThrough" TIMESTAMP(3),
ADD COLUMN     "planId" UUID,
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "providerSubscriptionRef" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "status" "SubscriptionStatus" NOT NULL DEFAULT 'INCOMPLETE',
ALTER COLUMN "access" SET DEFAULT 'ACTIVE',
ALTER COLUMN "plan" DROP NOT NULL,
ALTER COLUMN "plan" DROP DEFAULT;

-- CreateTable
CREATE TABLE "StoreImage" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPlan" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'TND',
    "interval" "BillingInterval" NOT NULL,
    "features" TEXT[],
    "conditions" VARCHAR(1500) NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPayment" (
    "id" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT,
    "beneficiary" TEXT NOT NULL,
    "sealedCheckout" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "held" BOOLEAN NOT NULL DEFAULT false,
    "amount" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'TND',
    "interval" "BillingInterval" NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionEvent" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "paymentId" UUID NOT NULL,
    "bodyHash" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StoreImage_key_key" ON "StoreImage"("key");

-- CreateIndex
CREATE INDEX "StoreImage_userId_idx" ON "StoreImage"("userId");

-- CreateIndex
CREATE INDEX "SubscriptionPayment_subscriptionId_createdAt_idx" ON "SubscriptionPayment"("subscriptionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPayment_provider_reference_key" ON "SubscriptionPayment"("provider", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionEvent_provider_eventId_key" ON "SubscriptionEvent"("provider", "eventId");

-- CreateIndex
CREATE INDEX "PlatformSubscription_status_paidThrough_idx" ON "PlatformSubscription"("status", "paidThrough");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformSubscription_provider_providerSubscriptionRef_key" ON "PlatformSubscription"("provider", "providerSubscriptionRef");

-- AddForeignKey
ALTER TABLE "StoreImage" ADD CONSTRAINT "StoreImage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformSubscription" ADD CONSTRAINT "PlatformSubscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "PlatformSubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionEvent" ADD CONSTRAINT "SubscriptionEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve existing public catalogs/images. Pilot flags do NOT become paid memberships.
INSERT INTO "StoreImage" (id, "userId", key) SELECT id, "userId", "avatarKey" FROM "CreatorProfile" WHERE "avatarKey" IS NOT NULL;
UPDATE "Store" SET "publishedRevision" = 0, "publishedAt" = "updatedAt" WHERE published;
ALTER TABLE "SubscriptionPlan" ADD CHECK (amount BETWEEN 1 AND 1000000000 AND currency='TND');
ALTER TABLE "SubscriptionPayment" ADD CHECK (amount BETWEEN 1 AND 1000000000 AND currency='TND');
ALTER TABLE "PlatformSubscription" ADD CHECK (currency='TND' AND (amount IS NULL OR amount BETWEEN 1 AND 1000000000));
CREATE FUNCTION stello_immutable_offer() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF (NEW.name,NEW.amount,NEW.currency,NEW.interval,NEW.features,NEW.conditions) IS DISTINCT FROM (OLD.name,OLD.amount,OLD.currency,OLD.interval,OLD.features,OLD.conditions) THEN RAISE EXCEPTION 'issue a replacement membership offer'; END IF; RETURN NEW; END $$;
CREATE TRIGGER immutable_offer BEFORE UPDATE ON "SubscriptionPlan" FOR EACH ROW EXECUTE FUNCTION stello_immutable_offer();
ALTER TABLE "SubscriptionPayment" ADD CHECK (status <> 'SUCCEEDED' OR "verifiedAt" IS NOT NULL);
CREATE UNIQUE INDEX subscription_one_open ON "SubscriptionPayment"("subscriptionId") WHERE status IN ('CREATED','PENDING');
CREATE FUNCTION stello_membership_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.status='ACTIVE' AND (NEW."completedAt" IS NULL OR NEW."paidThrough" IS NULL OR NOT EXISTS
 (SELECT 1 FROM "SubscriptionPayment" p WHERE p."subscriptionId"=NEW.id AND p."planId"=NEW."planId" AND p.amount=NEW.amount AND p.currency=NEW.currency AND p.interval=NEW.interval AND p.status='SUCCEEDED' AND p."verifiedAt"=NEW."lastSuccessfulAt")) THEN RAISE EXCEPTION 'active membership requires verified term payment'; END IF; RETURN NEW; END $$;
CREATE TRIGGER membership_guard BEFORE INSERT OR UPDATE ON "PlatformSubscription" FOR EACH ROW EXECUTE FUNCTION stello_membership_guard();
