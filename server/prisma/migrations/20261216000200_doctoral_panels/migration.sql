CREATE TABLE "doctoral_panels" (
  "student_id" TEXT PRIMARY KEY REFERENCES "student_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "guide_id" TEXT NOT NULL,
  "chair_id" TEXT,
  "internal_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "allied_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "revision" INTEGER NOT NULL DEFAULT 0,
  "submitted_at" TIMESTAMP(3),
  "constituted_at" TIMESTAMP(3),
  "return_reason" TEXT
);
