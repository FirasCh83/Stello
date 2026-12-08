-- Existing password accounts keep their original credential; never join identities by email.
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL,
  ADD COLUMN "googleSubject" VARCHAR(255),
  ADD CONSTRAINT "user_one_sign_in_method" CHECK (num_nonnulls("passwordHash", "googleSubject") = 1);
CREATE UNIQUE INDEX "User_googleSubject_key" ON "User"("googleSubject");

CREATE TABLE "GoogleLoginAttempt" (
  "hash" TEXT NOT NULL PRIMARY KEY,
  "sealed" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "GoogleLoginAttempt_expiresAt_idx" ON "GoogleLoginAttempt"("expiresAt");
