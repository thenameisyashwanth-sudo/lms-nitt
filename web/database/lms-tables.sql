-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "lms";

-- CreateTable
CREATE TABLE "lms"."users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "roles" TEXT[],
    "department_id" TEXT,
    "person_id" TEXT,
    "programme" TEXT,
    "cr_class_id" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."materials" (
    "id" TEXT NOT NULL,
    "offering_id" TEXT NOT NULL,
    "course_code" TEXT NOT NULL,
    "course_name" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "semester_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "unit" INTEGER,
    "status" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."material_versions" (
    "id" TEXT NOT NULL,
    "material_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "uploaded_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."attendance_drafts" (
    "id" TEXT NOT NULL,
    "offering_id" TEXT NOT NULL,
    "course_code" TEXT NOT NULL,
    "course_name" TEXT NOT NULL,
    "class_label" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "faculty_id" TEXT NOT NULL,
    "absentees" TEXT[],
    "total" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "entered_at" TIMESTAMP(3),

    CONSTRAINT "attendance_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."cr_records" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "class_label" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "offering_id" TEXT NOT NULL,
    "course_code" TEXT NOT NULL,
    "course_name" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "faculty_id" TEXT NOT NULL,
    "faculty_name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "substitute_name" TEXT,
    "remark" TEXT,
    "marked_by_name" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cr_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."calendar_events" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "end_date" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."calendar_versions" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "published_by_name" TEXT NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "calendar_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."calendar_sheets" (
    "id" TEXT NOT NULL,
    "programmes" TEXT NOT NULL,
    "session" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "days" JSONB NOT NULL,
    "file_name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "uploaded_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),

    CONSTRAINT "calendar_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."activities" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "department_id" TEXT,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "href" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "read_at" TIMESTAMP(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."settings" (
    "id" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."guide_allotments" (
    "roll_no" TEXT NOT NULL,
    "guide_id" TEXT NOT NULL,
    "guide_name" TEXT NOT NULL,
    "project_title" TEXT,
    "allotted_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guide_allotments_pkey" PRIMARY KEY ("roll_no")
);

-- CreateTable
CREATE TABLE "lms"."reschedules" (
    "id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "source_date" TEXT NOT NULL,
    "target_date" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reschedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms"."timetable_decisions" (
    "class_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "decided_by" TEXT NOT NULL,
    "decided_on" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "timetable_decisions_pkey" PRIMARY KEY ("class_id")
);

-- CreateTable
CREATE TABLE "lms"."class_changes" (
    "id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "offering_id" TEXT NOT NULL,
    "course_code" TEXT NOT NULL,
    "course_name" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "class_label" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "faculty_id" TEXT NOT NULL,
    "faculty_name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "new_date" TEXT,
    "new_slot" INTEGER,
    "new_start" TEXT,
    "new_end" TEXT,
    "new_room" TEXT,
    "substitute_id" TEXT,
    "substitute_name" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "active_key" TEXT,
    "requested_by_id" TEXT NOT NULL,
    "requested_by_name" TEXT NOT NULL,
    "note" TEXT,
    "decided_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),

    CONSTRAINT "class_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "lms"."users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_person_id_key" ON "lms"."users"("person_id");

-- CreateIndex
CREATE INDEX "users_department_id_idx" ON "lms"."users"("department_id");

-- CreateIndex
CREATE INDEX "materials_offering_id_status_idx" ON "lms"."materials"("offering_id", "status");

-- CreateIndex
CREATE INDEX "materials_owner_id_idx" ON "lms"."materials"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "material_versions_material_id_version_key" ON "lms"."material_versions"("material_id", "version");

-- CreateIndex
CREATE INDEX "attendance_drafts_faculty_id_status_idx" ON "lms"."attendance_drafts"("faculty_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_drafts_offering_id_date_slot_key" ON "lms"."attendance_drafts"("offering_id", "date", "slot");

-- CreateIndex
CREATE INDEX "cr_records_faculty_id_date_idx" ON "lms"."cr_records"("faculty_id", "date");

-- CreateIndex
CREATE INDEX "cr_records_department_id_date_idx" ON "lms"."cr_records"("department_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "cr_records_class_id_date_slot_key" ON "lms"."cr_records"("class_id", "date", "slot");

-- CreateIndex
CREATE INDEX "calendar_events_start_date_idx" ON "lms"."calendar_events"("start_date");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_versions_version_key" ON "lms"."calendar_versions"("version");

-- CreateIndex
CREATE INDEX "calendar_sheets_status_idx" ON "lms"."calendar_sheets"("status");

-- CreateIndex
CREATE INDEX "activities_at_idx" ON "lms"."activities"("at");

-- CreateIndex
CREATE INDEX "activities_user_id_at_idx" ON "lms"."activities"("user_id", "at");

-- CreateIndex
CREATE INDEX "activities_department_id_at_idx" ON "lms"."activities"("department_id", "at");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "lms"."notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "guide_allotments_guide_id_idx" ON "lms"."guide_allotments"("guide_id");

-- CreateIndex
CREATE UNIQUE INDEX "reschedules_department_id_source_date_key" ON "lms"."reschedules"("department_id", "source_date");

-- CreateIndex
CREATE UNIQUE INDEX "reschedules_department_id_target_date_key" ON "lms"."reschedules"("department_id", "target_date");

-- CreateIndex
CREATE UNIQUE INDEX "class_changes_active_key_key" ON "lms"."class_changes"("active_key");

-- CreateIndex
CREATE INDEX "class_changes_date_status_idx" ON "lms"."class_changes"("date", "status");

-- CreateIndex
CREATE INDEX "class_changes_new_date_status_idx" ON "lms"."class_changes"("new_date", "status");

-- CreateIndex
CREATE INDEX "class_changes_department_id_date_idx" ON "lms"."class_changes"("department_id", "date");

-- CreateIndex
CREATE INDEX "class_changes_faculty_id_date_idx" ON "lms"."class_changes"("faculty_id", "date");
