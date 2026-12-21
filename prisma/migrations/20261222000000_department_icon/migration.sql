-- An emoji shown beside each department.
ALTER TABLE "Department" ADD COLUMN "icon" TEXT;

-- Starting icons for the departments that already exist.
UPDATE "Department" AS d SET "icon" = v.icon
FROM (VALUES
  ('content', '✍️'),
  ('finance', '💰'),
  ('hr', '🤝'),
  ('it', '💻'),
  ('marketing', '📣'),
  ('sales', '📈')
) AS v(name, icon)
WHERE lower(trim(d."name")) = v.name AND d."icon" IS NULL;
