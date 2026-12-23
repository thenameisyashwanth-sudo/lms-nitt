-- Template for the common database team. Generated from the list the LMS code uses.
-- Replace your_table and each your_column. Keep the names after "as" exactly as they are.
create schema if not exists campus;

-- Database team: Departments and who heads them
create view campus.departments as
select
  your_column::text as id, -- Short code, for example CSE
  your_column::text as name,
  your_column::text as hod_faculty_id
from your_table;

-- Database team: Current and past semesters
create view campus.semesters as
select
  your_column::text as id, -- Year first, for example 2026-27-ODD
  your_column::text as label,
  your_column::text as academic_year, -- 2026-27
  your_column::text as term, -- Odd or Even
  your_column::date as start_date,
  your_column::date as end_date,
  your_column::bool as is_current -- True for exactly one row
from your_table;

-- Database team: Teaching staff
create view campus.faculty as
select
  your_column::text as id, -- Faculty id, the same in every system
  your_column::text as name,
  your_column::text as email, -- Institute email, used to sign in
  your_column::text as designation,
  your_column::text as department_id,
  your_column::text as cabin,
  your_column::text as phone, -- Office phone
  your_column::text as office_hours,
  your_column::text as specialisation
from your_table;

-- Database team: A batch and section
create view campus.classes as
select
  your_column::text as id,
  your_column::text as label, -- B.Tech CSE, Semester 5, Section A
  your_column::text as department_id,
  your_column::text as programme, -- BTECH, MTECH or PHD
  your_column::int as semester,
  your_column::text as section,
  your_column::text as batch -- 2024 to 2028
from your_table;

-- Database team: Enrolled students. No personal details beyond these are needed
create view campus.students as
select
  your_column::text as roll_no, -- The same in every system
  your_column::text as register_no,
  your_column::text as name,
  your_column::text as email, -- Institute email, used to sign in
  your_column::text as programme, -- BTECH, MTECH or PHD
  your_column::text as department_id,
  your_column::text as class_id, -- Null for PhD scholars
  your_column::int as semester,
  your_column::text as batch, -- Year of joining
  your_column::text as advisor_id, -- Faculty id
  your_column::text as photo_url
from your_table;

-- Database team: Course catalogue
create view campus.courses as
select
  your_column::text as code,
  your_column::text as name,
  your_column::numeric as credits,
  your_column::text as type, -- Theory, Lab or Elective
  your_column::text as objectives,
  your_column::text[] as textbooks
from your_table;

-- Database team: Syllabus. May be empty at first
create view campus.course_units as
select
  your_column::text as course_code,
  your_column::int as unit,
  your_column::text as title,
  your_column::text as topics,
  your_column::int as hours
from your_table;

-- Database team: A course taught to one class in one semester, past ones included
create view campus.offerings as
select
  your_column::text as id, -- Letters, digits, _ and - only
  your_column::text as course_code,
  your_column::text as class_id,
  your_column::text as class_label, -- The class as it was in that semester
  your_column::text as department_id,
  your_column::text as programme,
  your_column::text as semester_id,
  your_column::text as faculty_id
from your_table;

-- Database team: Who takes which offering. This decides who can open a course and its files
create view campus.enrolments as
select
  your_column::text as offering_id,
  your_column::text as roll_no
from your_table;

-- Database team: Weekly plan of an offering. May be empty at first
create view campus.course_plan as
select
  your_column::text as offering_id,
  your_column::int as week,
  your_column::date as start_date,
  your_column::text as topic,
  your_column::int as unit,
  your_column::text as assessment
from your_table;

-- Database team: Institute notices. May be empty at first
create view campus.announcements as
select
  your_column::text as id,
  your_column::text as title,
  your_column::text as body,
  your_column::date as published_on,
  your_column::text as issued_by
from your_table;

-- Timetable team: Class hours of a day
create view campus.timetable_slots as
select
  your_column::text as id,
  your_column::time as start_time,
  your_column::time as end_time
from your_table;

-- Timetable team: Each revision and the dates it is in force
create view campus.timetable_versions as
select
  your_column::text as id,
  your_column::text as semester_id,
  your_column::int as revision,
  your_column::date as effective_from,
  your_column::date as effective_to, -- Null while in force
  your_column::bool as is_current -- True for exactly one row
from your_table;

-- Timetable team: One class hour in the week
create view campus.timetable_entries as
select
  your_column::text as version_id,
  your_column::int as day, -- 1 is Monday, 5 is Friday
  your_column::text as slot_id,
  your_column::text as offering_id,
  your_column::text as room
from your_table;

-- Timetable team: Where each class timetable stands
create view campus.timetable_status as
select
  your_column::text as class_id,
  your_column::int as revision,
  your_column::text as status, -- Awaiting approval, Changes requested, Approved or Published
  your_column::text as note,
  your_column::date as updated_on
from your_table;

-- PhD team: Stage of each scholar
create view campus.phd_scholars as
select
  your_column::text as roll_no,
  your_column::text as stage,
  your_column::text as co_guide
from your_table;

-- PhD team: Milestones in order
create view campus.phd_milestones as
select
  your_column::text as roll_no,
  your_column::int as position,
  your_column::text as name,
  your_column::date as completed_on,
  your_column::text as status -- Completed, In progress or Not started
from your_table;

-- PhD team: Doctoral committee, without the guide
create view campus.phd_committee as
select
  your_column::text as roll_no,
  your_column::int as position,
  your_column::text as name,
  your_column::text as role,
  your_column::text as department
from your_table;

