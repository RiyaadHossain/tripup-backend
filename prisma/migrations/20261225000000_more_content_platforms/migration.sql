-- More platforms for the content tracker, after the ones already there.
-- A platform the Content Manager has already added is left as it is.
INSERT INTO "content_platforms" ("id", "name", "icon", "color", "dailyTarget", "active", "sortOrder", "updatedAt")
SELECT gen_random_uuid()::text, p."name", p."icon", p."color", 0, true,
       (SELECT COALESCE(MAX("sortOrder"), 0) FROM "content_platforms") + p."position",
       CURRENT_TIMESTAMP
FROM (VALUES
  ('Threads',                 'threads',         '#000000', 1),
  ('YouTube',                 'youtube',         '#ff0000', 2),
  ('TikTok',                  'tiktok',          '#000000', 3),
  ('Substack',                'substack',        '#ff6719', 4),
  ('Bluesky',                 'bluesky',         '#1185fe', 5),
  ('Google Business Partner', 'google-business', '#4285f4', 6),
  ('Pinterest',               'pinterest',       '#bd081c', 7)
) AS p("name", "icon", "color", "position")
WHERE NOT EXISTS (
  SELECT 1 FROM "content_platforms" c
  WHERE LOWER(c."name") = LOWER(p."name") OR c."icon" = p."icon"
);
