-- Idempotent unique index for Order.externalId.
-- Safe on a fresh database: if "Order" does not exist yet, this is a no-op.
-- Never drops or rewrites rows. Duplicate non-NULL externalId values fail loudly.

DO $$
DECLARE
  dupes integer;
BEGIN
  IF to_regclass('public."Order"') IS NULL THEN
    RETURN;
  END IF;

  SELECT COUNT(*) INTO dupes
  FROM (
    SELECT "externalId"
    FROM "Order"
    WHERE "externalId" IS NOT NULL
    GROUP BY "externalId"
    HAVING COUNT(*) > 1
  ) d;

  IF dupes > 0 THEN
    RAISE EXCEPTION
      'Duplicate Order.externalId values block the unique constraint: %',
      dupes;
  END IF;

  CREATE UNIQUE INDEX IF NOT EXISTS "Order_externalId_key" ON "Order"("externalId");
  DROP INDEX IF EXISTS "Order_externalId_idx";
END $$;
