ALTER TABLE "category"
  ADD COLUMN "defaultSpreadMonths" INTEGER,
  ADD COLUMN "defaultSpreadFromJanuary" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "category_spread_default" CHECK (
    ("defaultSpreadMonths" IS NULL AND NOT "defaultSpreadFromJanuary")
    OR ("defaultSpreadMonths" IS NOT NULL AND "defaultSpreadMonths" BETWEEN 2 AND 120
        AND "type" = 'EXPENSE' AND "parentId" IS NOT NULL)
  );
