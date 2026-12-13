-- Schema parts that earlier migrations never created: lead source, profile
-- photos and the Designs table (plus Prisma's default clean-ups).
-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('FACEBOOK', 'LINKEDIN', 'INSTAGRAM', 'TWITTER', 'REDDIT', 'GOOGLE_MAPS', 'WEBSITE', 'COLD_EMAIL', 'COLD_CALL', 'DIRECT_CONTACT', 'REFERRAL', 'PERSONAL_CONNECTION', 'OTHER');
-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "source" "LeadSource";
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "profileImgUrl" TEXT;
-- AlterTable
ALTER TABLE "competition_badges" ALTER COLUMN "updatedAt" DROP DEFAULT;
-- AlterTable
ALTER TABLE "competition_challenges" ALTER COLUMN "teamIds" DROP DEFAULT,
ALTER COLUMN "updatedAt" DROP DEFAULT;
-- AlterTable
ALTER TABLE "competition_milestones" ALTER COLUMN "updatedAt" DROP DEFAULT;
-- AlterTable
ALTER TABLE "competition_performances" ALTER COLUMN "updatedAt" DROP DEFAULT;
-- AlterTable
ALTER TABLE "competition_scoring_rules" ALTER COLUMN "updatedAt" DROP DEFAULT;
-- AlterTable
ALTER TABLE "competition_teams" ALTER COLUMN "memberIds" DROP DEFAULT,
ALTER COLUMN "updatedAt" DROP DEFAULT;
-- AlterTable
ALTER TABLE "notifications" ALTER COLUMN "updatedAt" DROP DEFAULT;
-- AlterTable
ALTER TABLE "task_comments" ALTER COLUMN "updatedAt" DROP DEFAULT;
-- CreateTable
CREATE TABLE "Design" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "images" JSONB NOT NULL,
    "clientName" TEXT,
    "deliveryDate" DATE,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Design_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "Design_slug_key" ON "Design"("slug");
-- CreateIndex
CREATE INDEX "Design_isPublished_createdAt_idx" ON "Design"("isPublished", "createdAt" DESC);
-- CreateIndex
CREATE INDEX "Lead_source_idx" ON "Lead"("source");
