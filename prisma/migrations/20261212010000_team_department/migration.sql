-- Teams belong to a department (the same list tasks use) instead of a
-- free-text competition category. Every existing category becomes a
-- department (unless one with that name exists) and teams are linked to it.

INSERT INTO "Department" ("id", "name", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, c."name", NOW(), NOW()
FROM (
  SELECT "name" FROM "competition_categories"
  UNION
  SELECT DISTINCT "category" AS "name" FROM "competition_teams"
) c
WHERE NOT EXISTS (
  SELECT 1 FROM "Department" d WHERE LOWER(d."name") = LOWER(c."name")
);

ALTER TABLE "competition_teams" ADD COLUMN "departmentId" TEXT;

UPDATE "competition_teams" t
SET "departmentId" = (
  SELECT d."id" FROM "Department" d
  WHERE LOWER(d."name") = LOWER(t."category")
  ORDER BY d."createdAt"
  LIMIT 1
);

ALTER TABLE "competition_teams" ALTER COLUMN "departmentId" SET NOT NULL;

ALTER TABLE "competition_teams"
  ADD CONSTRAINT "competition_teams_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "competition_teams_departmentId_idx" ON "competition_teams"("departmentId");

DROP INDEX IF EXISTS "competition_teams_category_idx";
ALTER TABLE "competition_teams" DROP COLUMN "category";

DROP TABLE "competition_categories";
