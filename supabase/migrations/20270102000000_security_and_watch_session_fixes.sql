-- =============================================================================
-- FilmDrop: 20270102000000_security_and_watch_session_fixes.sql
-- Forward migration for existing databases that already ran 001_initial_schema.sql
-- =============================================================================

-- 1. Drop permissive purchases INSERT policy so clients cannot forge unpaid purchases
DROP POLICY IF EXISTS "service_role_purchases_insert" ON purchases;

-- 2. Deduplicate watch_sessions rows (keep highest watch_duration_seconds / newest row)
DELETE FROM watch_sessions ws
USING (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY viewer_id, film_id
           ORDER BY watch_duration_seconds DESC, started_at DESC, id DESC
         ) AS rn
  FROM watch_sessions
  WHERE viewer_id IS NOT NULL
) dup
WHERE ws.id = dup.id AND dup.rn > 1;

-- 3. Drop redundant explicit unique index (UNIQUE constraint creates its own index)
DROP INDEX IF EXISTS idx_watch_sessions_viewer_film;

-- 4. Ensure single UNIQUE(viewer_id, film_id) constraint exists for upsert ON CONFLICT
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'watch_sessions'::regclass
      AND contype = 'u'
      AND conname = 'watch_sessions_viewer_id_film_id_key'
  ) THEN
    ALTER TABLE watch_sessions
      ADD CONSTRAINT watch_sessions_viewer_id_film_id_key UNIQUE (viewer_id, film_id);
  END IF;
END $$;
