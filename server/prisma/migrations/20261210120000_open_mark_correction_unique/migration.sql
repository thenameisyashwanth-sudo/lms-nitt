-- Enforce at most one open (REQUESTED or HOD_REVIEWED) mark correction request per student_mark_id
CREATE UNIQUE INDEX IF NOT EXISTS "mark_correction_requests_open_unique_idx"
  ON "mark_correction_requests" ("student_mark_id")
  WHERE "status" IN ('REQUESTED', 'HOD_REVIEWED');
