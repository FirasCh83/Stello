-- A DB-operator bootstrap is not an action taken by the account receiving the grant.
ALTER TABLE "AuditLog" ALTER COLUMN "actorId" DROP NOT NULL;
ALTER TABLE "AuditLog" ADD CONSTRAINT "audit_actor_or_operator" CHECK ("actorId" IS NOT NULL OR action = 'OPERATOR_CLI_ADMIN_GRANT');
