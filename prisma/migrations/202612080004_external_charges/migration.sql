-- Actual external provider charges (only when confirmed), distinct from STELLO PlatformFee.
CREATE TABLE "ProviderCharge" (
  "id" UUID PRIMARY KEY, "paymentId" UUID NOT NULL REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reference" TEXT NOT NULL, "amount" INTEGER NOT NULL CHECK ("amount" >= 0),
  "taxIncluded" BOOLEAN, "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProviderCharge_paymentId_reference_key" UNIQUE ("paymentId","reference")
);
