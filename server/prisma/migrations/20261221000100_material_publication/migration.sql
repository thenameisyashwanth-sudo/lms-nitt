BEGIN;

ALTER TABLE "learning_materials" ALTER COLUMN "status" DROP DEFAULT;
ALTER TYPE "MaterialStatus" RENAME TO "MaterialStatus_old";
CREATE TYPE "MaterialStatus" AS ENUM ('PUBLISHED', 'UNPUBLISHED', 'ARCHIVED');

-- Existing private files must remain inaccessible to students.
ALTER TABLE "learning_materials" ALTER COLUMN "status" TYPE "MaterialStatus"
  USING (CASE WHEN "status"::text = 'DRAFT' THEN 'UNPUBLISHED'
              ELSE "status"::text END)::"MaterialStatus";
ALTER TABLE "learning_materials" ALTER COLUMN "status" SET DEFAULT 'PUBLISHED';
DROP TYPE "MaterialStatus_old";

UPDATE "material_versions" SET "change_notes" = 'Lab manual for Odd 2026.'
WHERE "file_name" = 'CS301_Lab1_POSIX_Threads.txt'
  AND "change_notes" = 'Draft lab manual prepared for Odd 2026 review.';

COMMIT;
