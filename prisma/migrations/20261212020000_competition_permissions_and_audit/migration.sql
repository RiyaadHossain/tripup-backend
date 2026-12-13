-- Track who created / last changed competition items.
ALTER TABLE "competition_badges" ADD COLUMN "createdById" TEXT, ADD COLUMN "updatedById" TEXT;
ALTER TABLE "competition_milestones" ADD COLUMN "createdById" TEXT, ADD COLUMN "updatedById" TEXT;
ALTER TABLE "competition_challenges" ADD COLUMN "createdById" TEXT, ADD COLUMN "updatedById" TEXT;
ALTER TABLE "competition_scoring_rules" ADD COLUMN "updatedById" TEXT;

-- Separate permissions for badges, milestones and scoring rules / winners.
-- Nobody gets them automatically (Super Admin always can); grant them on a role.
INSERT INTO "Permission" ("id", "module", "action", "createdAt")
SELECT gen_random_uuid()::text, m.module, a.action::"PermissionAction", now()
FROM (VALUES ('competition_badges'), ('competition_milestones'), ('competition_scoring')) AS m(module)
CROSS JOIN (VALUES ('READ'), ('CREATE'), ('UPDATE'), ('DELETE')) AS a(action)
ON CONFLICT ("module", "action") DO NOTHING;
