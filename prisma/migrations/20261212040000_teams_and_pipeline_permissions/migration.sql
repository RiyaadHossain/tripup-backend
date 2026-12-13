-- Own permissions for the Lead Pipeline page and for Teams, so a role can be
-- given or denied each page on its own.
INSERT INTO "Permission" ("id", "module", "action", "createdAt")
SELECT gen_random_uuid()::text, m.module, a.action::"PermissionAction", now()
FROM (VALUES ('lead_pipeline'), ('teams')) AS m(module)
CROSS JOIN (VALUES ('READ'), ('CREATE'), ('UPDATE'), ('DELETE')) AS a(action)
ON CONFLICT ("module", "action") DO NOTHING;

-- Keep today's access: roles that could see leads keep the pipeline, and
-- roles that could view/manage the competition keep the same on teams.
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT rp."roleId", np."id"
FROM "RolePermission" rp
JOIN "Permission" op ON op."id" = rp."permissionId"
JOIN "Permission" np ON np."action" = op."action"
  AND ((op."module" = 'leads' AND op."action" = 'READ' AND np."module" = 'lead_pipeline')
    OR (op."module" = 'competition' AND np."module" = 'teams'))
ON CONFLICT DO NOTHING;
