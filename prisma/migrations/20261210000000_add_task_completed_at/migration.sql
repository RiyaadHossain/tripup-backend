-- Track when a task was completed so member performance trends are accurate.
ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3);

-- Backfill: tasks already DONE get their last update time as the best
-- available approximation of completion time.
UPDATE "Task" SET "completedAt" = "updatedAt" WHERE "status" = 'DONE' AND "completedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "Task_completedAt_idx" ON "Task"("completedAt");
