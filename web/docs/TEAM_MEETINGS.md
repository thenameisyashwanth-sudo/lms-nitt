# What to discuss with each team

Meet the database team first. Their answers decide how the other two connect.

**Our position in one minute.** "The LMS already runs on PostgreSQL. All our tables are in one schema called `lms`, so they cannot clash with yours. We read students, courses and timetables through a few views. Your tables can look any way you like, and only the views have to match. We never write to another team's tables."

## 1. Common database team

**Ask first**

1. Is it PostgreSQL, and which version? *If it is MySQL or something else, tell us today: our database layer has to change.*
2. Can we get our own schema, `lms`, in it?
3. Where does it run, and can our laptops reach it? Can we have a login by tomorrow afternoon, even for a test copy?
4. May we see your table list or ER diagram? We need students, faculty, departments, classes, courses, enrolments and semesters.
5. Who fills in the students, courses and enrolments, now that MIS data is not available? Is there sample data today?
6. What identifies a person: roll number and faculty id? Will every project use the same ones?
7. Does another project also store users, attendance or course files? If so, whose table is the main one?
8. After the internship, who runs the server, takes backups and changes the tables?

**Give them**

- `docs/COMMON_DATABASE.md`: the steps, and every view we read
- `database/lms-tables.sql`: our 14 tables, ready to run
- `database/campus-views.template.sql`: views to fill in with their column names
- `database/lms-login.sql`: a login that can change only our schema

**Leave with:** the database type, a test login (sent privately), and the name of the person who will write the views.

## 2. Timetable team

**Ask first**

1. Is your data moving into the common database? When? *If yes, we read it there and you build no API.*
2. Which tables hold the weekly timetable, class hours, rooms and versions?
3. Do you use the same class ids, course codes and faculty ids as the common database?
4. Who approves a timetable: the HOD in our app, or someone in yours? It should happen in one place only.
5. When an HOD moves a working day in the LMS, can your app read it from `lms.reschedules`? Can it read changes to single classes from `lms.class_changes`?
6. What is the address of your app, so we can add a button to it? How do people sign in there?

**Give them**

- The "Views from the Timetable team" part of `docs/COMMON_DATABASE.md` (4 views)
- `docs/INTEGRATION_CONTRACTS.md`, only if they prefer an API

**Leave with:** their app's address, sample data for one class, and a decision on who approves.

## 3. PhD team

**Ask first**

1. Is your data moving into the common database? When?
2. Which stages and milestones do you record, and where is the doctoral committee kept?
3. Do you identify scholars by roll number?
4. The Dean allots guides in the LMS. Can your app read them from `lms.guide_allotments`, or do you already do this? It should happen in one place only.
5. What is the address of your app, so we can add a button to it?
6. How do scholars sign in? If both apps use the institute Google account, they will not need a second password.

**Give them**

- The "Views from the PhD team" part of `docs/COMMON_DATABASE.md` (3 views)

**Leave with:** their app's address, sample data for one scholar, and a decision on who allots guides.

## MIS

There is nothing to connect. Marks, official attendance and project reviews open the MIS website, https://misreg.nitt.edu/STUDENTREG. Ask your mentor two things:

- Is this the right address for faculty too? Its name suggests student registration.
- Can the institute give a one-time list of students, faculty and course registrations for the common database? Without it, the LMS can only show sample people.

## Plan for the prototype

| When | What |
|---|---|
| First | Meet the database team, share the four files, get a test login |
| Next | They run our tables and write the views they can. We run `npm run db:check` and fix what it names |
| Same time | Get the Timetable and PhD app addresses, and set `TIMETABLE_PORTAL_URL` and `PHD_PORTAL_URL` |
| Two hours before | Try the whole demo on their database |
| If anything is not ready | Show it on our local database (`npm run db:local`). It has the same tables and views, so only the address changes later |

## Message to send before the meeting

> Hi, we are the LMS team. We want to connect the LMS to your system for the prototype. Our app is ready on PostgreSQL and we have written down exactly which data we need. Can we meet for 20 minutes today? Please bring your table list or ER diagram, the address of your app if it is running, and tell us which database you use. We will bring our tables and a ready template for the connection.
