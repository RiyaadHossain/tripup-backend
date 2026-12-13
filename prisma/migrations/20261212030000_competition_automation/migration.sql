-- Real "conversion amount": the deal value recorded on a converted lead.
ALTER TABLE "Lead" ADD COLUMN "dealValue" DOUBLE PRECISION;

-- Automatic awards (badges, milestones, challenge wins, monthly winners).
ALTER TABLE "competition_achievements"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "period" TEXT,
  ADD COLUMN "awardKey" TEXT;
UPDATE "competition_achievements" SET "kind" = 'badge' WHERE "badgeId" IS NOT NULL;
CREATE UNIQUE INDEX "competition_achievements_awardKey_key" ON "competition_achievements"("awardKey");

ALTER TABLE "competition_milestones" ADD COLUMN "completedAt" TIMESTAMP(3);
ALTER TABLE "competition_challenges" ADD COLUMN "winnerTeamId" TEXT, ADD COLUMN "completedAt" TIMESTAMP(3);

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ACHIEVEMENT_EARNED';
