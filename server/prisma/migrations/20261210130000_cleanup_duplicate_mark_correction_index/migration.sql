-- The earlier security migration already creates the equivalent partial unique index.
DROP INDEX IF EXISTS "mark_correction_requests_open_unique_idx";
