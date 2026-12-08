-- Prisma does not model CHECK constraints. Prices are integer millimes, never floats.
ALTER TABLE "User" ADD CHECK (email = lower(email));
ALTER TABLE "CreatorProfile" ADD CHECK (username ~ '^[a-z][a-z0-9-]{2,31}$');
ALTER TABLE "Product" ADD CHECK (price BETWEEN 1 AND 1000000000 AND currency = 'TND');
ALTER TABLE "Order" ADD CHECK (amount > 0 AND currency = 'TND');
ALTER TABLE "Payment" ADD CHECK (amount > 0 AND currency = 'TND');
ALTER TABLE "OrderItem" ADD CHECK (amount > 0);
ALTER TABLE "PlatformFee" ADD CHECK (amount >= 0);
ALTER TABLE "Refund" ADD CHECK (amount > 0);
ALTER TABLE "Settlement" ADD CHECK (amount >= 0);
ALTER TABLE "CreatorSale" ADD CHECK (gross > 0);
ALTER TABLE "ProductFile" ADD CHECK (size BETWEEN 1 AND 12582912);
CREATE UNIQUE INDEX "one_capture_per_order" ON "Payment"("orderId") WHERE status IN ('SUCCEEDED','REFUNDED');
-- Historical snapshots may only refer to the right store, product and version.
CREATE FUNCTION stello_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Order" o JOIN "Product" p ON p."storeId"=o."storeId" JOIN "ProductFile" f ON f."productId"=p.id WHERE o.id=NEW."orderId" AND p.id=NEW."productId" AND f.id=NEW."fileId" AND o.amount=NEW.amount) THEN RAISE EXCEPTION 'invalid order snapshot'; END IF; RETURN NEW; END $$;
CREATE TRIGGER item_guard BEFORE INSERT OR UPDATE ON "OrderItem" FOR EACH ROW EXECUTE FUNCTION stello_item_guard();
CREATE FUNCTION stello_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.status=NEW.status THEN RETURN NEW; END IF;
 IF (NEW.status='PAID' AND OLD.status IN ('PENDING','FAILED','CANCELLED') AND EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId"=NEW.id AND p.amount=NEW.amount AND p.status='SUCCEEDED')) OR (OLD.status='PENDING' AND NEW.status IN ('FAILED','CANCELLED')) OR (OLD.status='PAID' AND NEW.status='REFUNDED' AND EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId"=NEW.id AND p.status='REFUNDED')) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'invalid order transition'; END $$;
CREATE TRIGGER order_guard BEFORE UPDATE OF status ON "Order" FOR EACH ROW EXECUTE FUNCTION stello_order_guard();
CREATE FUNCTION stello_sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Payment" p JOIN "Order" o ON o.id=p."orderId" WHERE p.id=NEW."paymentId" AND o.id=NEW."orderId" AND o.status='PAID' AND p.status='SUCCEEDED' AND o.amount=p.amount AND NEW.gross=o.amount) THEN RAISE EXCEPTION 'sale requires verified payment'; END IF; RETURN NEW; END $$;
CREATE TRIGGER sale_guard BEFORE INSERT ON "CreatorSale" FOR EACH ROW EXECUTE FUNCTION stello_sale_guard();
CREATE FUNCTION stello_entitlement_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "OrderItem" i JOIN "CreatorSale" s ON s."orderId"=i."orderId" WHERE i.id=NEW."itemId") THEN RAISE EXCEPTION 'entitlement requires recorded sale'; END IF; RETURN NEW; END $$;
CREATE TRIGGER entitlement_guard BEFORE INSERT ON "Entitlement" FOR EACH ROW EXECUTE FUNCTION stello_entitlement_guard();
