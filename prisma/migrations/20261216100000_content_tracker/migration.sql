-- CreateTable
CREATE TABLE "content_platforms" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT 'other',
    "color" TEXT NOT NULL DEFAULT '#64748b',
    "dailyTarget" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "content_platforms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_entries" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL,
    "links" TEXT[],
    "note" TEXT,
    "platformId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "milestoneId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "content_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milestone_content_targets" (
    "milestoneId" TEXT NOT NULL,
    "platformId" TEXT NOT NULL,
    "target" INTEGER NOT NULL,

    CONSTRAINT "milestone_content_targets_pkey" PRIMARY KEY ("milestoneId","platformId")
);

-- CreateIndex
CREATE UNIQUE INDEX "content_platforms_name_key" ON "content_platforms"("name");

-- CreateIndex
CREATE INDEX "content_entries_date_idx" ON "content_entries"("date");

-- CreateIndex
CREATE INDEX "content_entries_userId_date_idx" ON "content_entries"("userId", "date");

-- CreateIndex
CREATE INDEX "content_entries_milestoneId_idx" ON "content_entries"("milestoneId");

-- AddForeignKey
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_platformId_fkey" FOREIGN KEY ("platformId") REFERENCES "content_platforms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_entries" ADD CONSTRAINT "content_entries_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_content_targets" ADD CONSTRAINT "milestone_content_targets_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_content_targets" ADD CONSTRAINT "milestone_content_targets_platformId_fkey" FOREIGN KEY ("platformId") REFERENCES "content_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Default platforms (the Content Manager can rename, reorder, add or turn them off).
INSERT INTO "content_platforms" ("id", "name", "icon", "color", "dailyTarget", "active", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid()::text, 'Website',   'website',   '#84cc16', 0, true, 1, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Facebook',  'facebook',  '#1877f2', 0, true, 2, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'LinkedIn',  'linkedin',  '#0a66c2', 0, true, 3, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Instagram', 'instagram', '#e1306c', 0, true, 4, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'X',         'x',         '#111827', 0, true, 5, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Reddit',    'reddit',    '#ff4500', 0, true, 6, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Quora',     'quora',     '#b92b27', 0, true, 7, CURRENT_TIMESTAMP);

-- Content tracker permission: everyone views, content roles log, the Content Manager manages.
INSERT INTO "Permission" ("id", "module", "action")
SELECT gen_random_uuid()::text, 'content_tracker', a::"PermissionAction"
FROM unnest(ARRAY['READ', 'CREATE', 'UPDATE', 'DELETE']) AS a
ON CONFLICT ("module", "action") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
JOIN "Permission" p ON p."module" = 'content_tracker'
WHERE p."action" = 'READ'
   OR (r."name" = 'Content Manager')
   OR (r."name" = 'Content Executive' AND p."action" = 'CREATE')
ON CONFLICT DO NOTHING;
