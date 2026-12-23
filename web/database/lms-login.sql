-- A login for the LMS: full use of its own schema, read-only use of the shared views.
-- Run it as an administrator, after lms-tables.sql and the campus views. Set a strong password yourself.
create role lms_app login;
-- In psql, run this next. It asks for the password without showing or logging it:
--   \password lms_app

grant usage on schema lms, campus to lms_app;
grant select, insert, update, delete on all tables in schema lms to lms_app;
grant select on all tables in schema campus to lms_app;
alter default privileges in schema lms grant select, insert, update, delete on tables to lms_app;
alter default privileges in schema campus grant select on tables to lms_app;

-- Let the other teams read what the LMS decides. Replace the role names with theirs.
-- grant usage on schema lms to phd_app, timetable_app;
-- grant select on lms.guide_allotments to phd_app;
-- grant select on lms.reschedules, lms.class_changes, lms.timetable_decisions to timetable_app;
