BEGIN;
ALTER TABLE "users" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "academic_years_single_current_idx" ON "academic_years" ("is_current") WHERE "is_current" = true;
CREATE UNIQUE INDEX "semesters_single_active_idx" ON "semesters" ("is_active") WHERE "is_active" = true;
CREATE UNIQUE INDEX "mark_correction_requests_single_pending_idx" ON "mark_correction_requests" ("student_mark_id") WHERE "status" IN ('REQUESTED', 'HOD_REVIEWED');
COMMIT;
