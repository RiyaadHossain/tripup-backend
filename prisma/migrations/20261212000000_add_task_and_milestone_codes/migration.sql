-- Sequential numbers behind task codes (TASK-42) and milestone codes (MS-7).
-- Existing rows are numbered in the order they were created.

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'TASK_COMMENTED';

-- Task
ALTER TABLE "Task" ADD COLUMN "number" INTEGER;
UPDATE "Task" t SET "number" = n.rn
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY "createdAt", id) AS rn FROM "Task") n
WHERE t.id = n.id;
CREATE SEQUENCE "Task_number_seq" OWNED BY "Task"."number";
SELECT setval('"Task_number_seq"', COALESCE((SELECT MAX("number") FROM "Task"), 0) + 1, false);
ALTER TABLE "Task" ALTER COLUMN "number" SET DEFAULT nextval('"Task_number_seq"');
ALTER TABLE "Task" ALTER COLUMN "number" SET NOT NULL;
CREATE UNIQUE INDEX "Task_number_key" ON "Task"("number");

-- Milestone
ALTER TABLE "Milestone" ADD COLUMN "number" INTEGER;
UPDATE "Milestone" m SET "number" = n.rn
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY "createdAt", id) AS rn FROM "Milestone") n
WHERE m.id = n.id;
CREATE SEQUENCE "Milestone_number_seq" OWNED BY "Milestone"."number";
SELECT setval('"Milestone_number_seq"', COALESCE((SELECT MAX("number") FROM "Milestone"), 0) + 1, false);
ALTER TABLE "Milestone" ALTER COLUMN "number" SET DEFAULT nextval('"Milestone_number_seq"');
ALTER TABLE "Milestone" ALTER COLUMN "number" SET NOT NULL;
CREATE UNIQUE INDEX "Milestone_number_key" ON "Milestone"("number");
