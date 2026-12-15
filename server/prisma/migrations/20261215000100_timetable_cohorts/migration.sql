ALTER TYPE "TimetableStatus" ADD VALUE 'DEAN_APPROVED';
ALTER TYPE "TimetableStatus" ADD VALUE 'DEAN_REJECTED';
ALTER TABLE "timetable_drafts"
  ADD COLUMN "programme_id" TEXT REFERENCES "programmes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "batch_label" TEXT,
  ADD COLUMN "section" TEXT,
  ADD COLUMN "submitted_by_id" TEXT;
-- Historical department-wide timetables retain a distinct, unscoped identity.
CREATE UNIQUE INDEX "published_timetable_cohort" ON "timetable_drafts"
  ("semester_id", "department_id", COALESCE("programme_id", ''), COALESCE("batch_label", ''), COALESCE("section", ''))
  WHERE "status" = 'PUBLISHED';
