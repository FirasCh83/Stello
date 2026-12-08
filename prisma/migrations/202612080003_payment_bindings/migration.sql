-- Reject writes that disagree with the original order even outside the ORM.
CREATE FUNCTION stello_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Order" o WHERE o.id=NEW."orderId" AND o.amount=NEW.amount AND o.currency=NEW.currency) THEN RAISE EXCEPTION 'payment does not match order'; END IF;
 IF TG_OP='UPDATE' THEN
   IF NEW."orderId"<>OLD."orderId" OR NEW.amount<>OLD.amount OR NEW.currency<>OLD.currency OR NEW.beneficiary<>OLD.beneficiary OR NEW.provider<>OLD.provider OR (OLD.reference IS NOT NULL AND NEW.reference IS DISTINCT FROM OLD.reference) THEN RAISE EXCEPTION 'immutable payment binding'; END IF;
   IF NEW.status<>OLD.status AND NOT ((OLD.status='CREATED' AND NEW.status IN ('PENDING','FAILED','EXPIRED','SUCCEEDED')) OR (OLD.status='PENDING' AND NEW.status IN ('FAILED','EXPIRED','SUCCEEDED')) OR (OLD.status IN ('FAILED','EXPIRED') AND NEW.status IN ('FAILED','EXPIRED','SUCCEEDED')) OR (OLD.status='SUCCEEDED' AND NEW.status='REFUNDED')) THEN RAISE EXCEPTION 'invalid payment transition'; END IF;
 END IF; RETURN NEW; END $$;
CREATE TRIGGER payment_guard BEFORE INSERT OR UPDATE ON "Payment" FOR EACH ROW EXECUTE FUNCTION stello_payment_guard();
