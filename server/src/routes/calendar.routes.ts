import requests from './calendarRequests.js';
import { dated } from './oneDay.js';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { sendSuccess } from '../lib/response.js';
import {
  day,
  fields,
  validate,
  holiday,
  holidays,
  presets,
  januarySchedule,
  Entry,
  dateIST,
  calendarFile,
} from './calendarData.js';
const router = Router();
const eventsKey = 'academic_calendar_events_v1',
  holidaysKey = 'academic_calendar_holidays_v1';
function denied(): never {
  throw new AppError(403, 'FORBIDDEN', 'Calendar access denied.');
}
const query = z
  .object({
    from: day,
    to: day,
    departmentId: z.string().uuid().optional(),
    programmeLevel: z.enum(['UG', 'PG', 'PHD']).optional(),
    category: z.string().optional(),
    source: z.enum(['ALL', 'LIVE', 'CALENDAR']).default('ALL'),
    search: z.string().max(150).optional(),
  })
  .refine(
    (q) => q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) <= 366 * 86400000,
    'Choose a range of up to one year.',
  );
router.use(authenticate);
router.use('/change-requests', requests);
router.route(['/', '/export.ics', '/sync-holidays', '/:id']).all(async (req, res, next) => {
  try {
    const auth = req.auth!,
      user = auth.user;
    const a = auth.activeAssignment ?? auth.assignments[0];
    if (!a || !a.permissions.some((p) => ['profile:view_own', 'semester:view'].includes(p))) denied();
    const role = a.roleCode,
      central = a.scopeType === 'INSTITUTE' && (role === 'ADMIN' || role === 'DEAN_ACADEMICS');
    const hod = role === 'HOD' && a.scopeType === 'DEPARTMENT' && !!a.scopeId;
    const institute = central;
    const admin = role === 'ADMIN';
    const student = role === 'STUDENT' ? user.studentProfile : null,
      faculty = role === 'FACULTY' ? user.facultyProfile : null;
    if (!student && !faculty && !hod && !institute) denied();
    const dept = hod ? a.scopeId : (student?.departmentId ?? faculty?.departmentId);
    const mayEdit = (e: Entry) => central && (!admin || e.category === 'GOVT_HOLIDAY');
    const sync = req.path === '/sync-holidays';
    if (req.method !== 'GET') {
      if (!central || (sync && !admin)) denied();
      const key = sync ? holidaysKey : eventsKey;
      let remote: Entry[] = [];
      if (sync) {
        if (req.method !== 'POST') denied();
        const year = z.coerce.number().int().min(2026).max(2027).parse(req.body.year);
        try {
          const response = await fetch('https://date.nager.at/api/v3/PublicHolidays/' + year + '/IN', {
            signal: AbortSignal.timeout(2500),
          });
          if (response.ok)
            remote = z
              .array(
                z.object({
                  date: day,
                  name: z.string().max(120),
                  counties: z.array(z.string()).nullish(),
                }),
              )
              .max(150)
              .parse(await response.json())
              .filter(
                (r) => r.date.startsWith(year + '-') && (!r.counties || r.counties.includes('IN-TN')),
              )
              .map((r) => holiday(r.date, r.name, true));
        } catch {
          remote = [];
        }
      }
      const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe('SELECT 1 FROM pg_advisory_xact_lock(17201622)');
        const current = await tx.lmsSetting.findUnique({ where: { key } });
        const rows = current ? (current.value as unknown as Entry[]) : sync ? [] : [...presets];
        const index = rows.findIndex((e) => e.id === req.params.id);
        const old = rows[index];
        let output: object;
        if (sync) {
          let added = 0,
            updated = 0;
          for (const item of [...holidays, ...remote].filter((e) =>
            e.startDate.startsWith(String(req.body.year) + '-'),
          )) {
            const existing = rows.findIndex((e) => e.externalRefKey === item.externalRefKey);
            if (existing < 0) {
              rows.push(item);
              added++;
            } else if (rows[existing].title !== item.title) {
              rows[existing] = item;
              updated++;
            }
          }
          output = {
            syncedFrom: remote.length ? 'LIVE_API' : 'OFFICIAL_DATASET',
            total: rows.filter((e) => e.startDate.startsWith(String(req.body.year) + '-')).length,
            added,
            updated,
          };
        } else {
          const create = req.method === 'POST' && req.path === '/';
          if (!create) {
            if (!old) throw new AppError(404, 'MISSING', 'Event not found.');
            if (!mayEdit(old)) denied();
          }
          if (req.method === 'DELETE') {
            rows.splice(index, 1);
            output = { id: old.id };
          } else {
            if (!create && req.method !== 'PATCH') denied();
            const data = validate.parse({ ...old, ...req.body });
            if (data.isAllDay) {
              delete data.startTime;
              delete data.endTime;
            }
            if (admin && data.category !== 'GOVT_HOLIDAY') denied();
            if (
              (data.departmentId &&
                !(await tx.department.findUnique({ where: { id: data.departmentId } }))) ||
              (data.semesterId && !(await tx.semester.findUnique({ where: { id: data.semesterId } })))
            )
              throw new AppError(400, 'INVALID', 'Unknown department or semester.');
            const event = { ...data, id: old?.id ?? randomUUID(), owner: role };
            if (create) rows.push(event);
            else rows[index] = event;
            output = event;
          }
        }
        const value = JSON.parse(JSON.stringify(rows));
        await tx.lmsSetting.upsert({
          where: { key },
          create: { key, value, updatedById: user.id },
          update: { value, updatedById: user.id },
        });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            module: 'ACADEMIC_CALENDAR',
            action: sync ? 'SYNC_HOLIDAYS' : 'CALENDAR_' + req.method,
            entityType: 'CalendarEvent',
            entityId: (output as { id?: string }).id ?? key,
            auditScope: hod ? 'DEPARTMENT' : 'ACADEMIC_WORKFLOW',
            departmentId: hod ? dept : null,
            oldValue: old ? JSON.parse(JSON.stringify(old)) : undefined,
            newValue: JSON.parse(JSON.stringify(output)),
          },
        });
        return output;
      });
      return sendSuccess(res, result, req.method === 'POST' && !sync ? 201 : 200);
    }
    if (!['/', '/export.ics'].includes(req.path)) return next();
    const today = dateIST(new Date());
    const q = query.parse({
      from: today.slice(0, 4) + '-01-01',
      to: today.slice(0, 4) + '-12-31',
      ...req.query,
    });
    const range = {
      gte: new Date(q.from + 'T00:00:00+05:30'),
      lte: new Date(q.to + 'T23:59:59.999+05:30'),
    };
    const [departments, semesters, programme, stored] = await Promise.all([
      prisma.department.findMany({
        where: { id: institute ? undefined : dept! },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
      prisma.semester.findMany({ select: { id: true, name: true, startDate: true, endDate: true } }),
      student ? prisma.programme.findUnique({ where: { id: student.programmeId } }) : null,
      Promise.all(
        [eventsKey, holidaysKey].map(async (key) => {
          const existing = await prisma.lmsSetting.findUnique({ where: { key } });
          return (
            existing ??
            prisma.lmsSetting.upsert({
              where: { key },
              create: { key, value: JSON.parse(JSON.stringify(key === eventsKey ? presets : holidays)) },
              update: {},
            })
          );
        }),
      ),
    ]);
    const entries: Entry[] = institute || hod || programme?.level === 'UG' ? [...januarySchedule] : [];
    const references = new Map(holidays.map((h) => [h.id, h]));
    for (const saved of stored[1].value as unknown as Entry[]) {
      if (!references.has(saved.id)) references.set(saved.id, saved);
    }
    entries.push(...references.values());
    for (const e of stored[0].value as unknown as Entry[]) {
      if (!institute && e.departmentId && e.departmentId !== dept) continue;
      if (student && !['ALL', 'STUDENTS_ALL', programme?.level].includes(e.audience)) continue;
      if (faculty && !['ALL', 'FACULTY', 'FACULTY_AND_HOD'].includes(e.audience)) continue;
      entries.push(e);
    }
    function live(
      id: string,
      title: string,
      category: Entry['category'],
      date: Date,
      extra: Partial<Entry> = {},
    ) {
      const startDate = dateIST(date);
      entries.push({
        ...fields.parse({ title: title.slice(0, 150), category, startDate, endDate: startDate }),
        id,
        source: 'LIVE',
        ...extra,
      });
    }
    for (const term of semesters) {
      live(term.id + '-start', term.name + ' begins', 'SEMESTER_DATE', term.startDate);
      live(term.id + '-end', term.name + ' ends', 'SEMESTER_DATE', term.endDate);
    }
    const committee = a.scopeType === 'PHD_COMMITTEE';
    if (!committee && !admin) {
      const reviews = await prisma.projectReview.findMany({
        where: {
          scheduledAt: range,
          project: student
            ? { studentId: student.id }
            : faculty
              ? {
                  OR: [{ supervisorId: faculty.id }, { panelUserIds: { has: user.id } }],
                  ...(a.scopeType === 'PROJECT_PANEL' ? { id: a.scopeId! } : {}),
                }
              : hod
                ? { student: { departmentId: dept! } }
                : {},
        },
        include: { project: { include: { student: { include: { programme: true } } } } },
      });
      for (const r of reviews) {
        const s = r.project.student;
        live(
          r.id,
          'Review ' + r.reviewNumber + ' · ' + r.project.title,
          s.programme.level === 'PG' ? 'PG_REVIEW' : 'BTP_HONOURS_REVIEW',
          r.scheduledAt,
          {
            departmentId: s.departmentId,
            programmeLevel: s.programme.level,
            location: r.venue ?? '',
            description: r.status.replaceAll('_', ' '),
            isAllDay: false,
            startTime: new Date(r.scheduledAt.getTime() + 19800000).toISOString().slice(11, 16),
            linkTo: student || faculty || hod || role === 'DEAN_ACADEMICS' ? '/projects-phd' : undefined,
          },
        );
      }
    }
    const dean = role === 'DEAN_ACADEMICS';
    if (student || hod || dean || (faculty && committee)) {
      const where = {
        studentId: student?.id ?? (committee ? a.scopeId! : undefined),
        student: hod
          ? { departmentId: dept! }
          : faculty
            ? { phdCommittees: { some: { facultyId: faculty.id } } }
            : undefined,
        isPublished: dean || committee ? undefined : true,
      };
      const include = {
        student: { select: { departmentId: true, user: { select: { fullName: true } } } },
      };
      const evaluations = await prisma.phdEvaluation.findMany({
        where: { ...where, evaluationDate: range },
        include,
      });
      const progress = await prisma.phdProgressReview.findMany({
        where: { ...where, reviewDate: range },
        include,
      });
      for (const r of [...evaluations, ...progress]) {
        const title = ('reviewType' in r ? r.reviewType : r.evaluationType)
          .toLowerCase()
          .replaceAll('_', ' ');
        live(
          r.id,
          title[0].toUpperCase() + title.slice(1),
          'PHD_MILESTONE',
          'reviewDate' in r ? r.reviewDate : r.evaluationDate!,
          {
            departmentId: r.student.departmentId,
            programmeLevel: 'PHD',
            description: [r.student.user.fullName, 'topicTitle' in r ? r.topicTitle : null]
              .filter(Boolean)
              .join(' · '),
            linkTo: '/projects-phd?tab=phd',
          },
        );
      }
    }
    if (student || hod || dean || (faculty && !committee && a.scopeType !== 'PROJECT_PANEL')) {
      const marks = await prisma.studentMark.findMany({
        where: {
          status: 'PUBLISHED',
          publishedAt: range,
          studentId: student?.id,
          component: {
            courseOffering: student
              ? { enrolments: { some: { studentId: student.id, isActive: true } } }
              : faculty
                ? {
                    facultyAssignments: { some: { facultyId: faculty.id } },
                    id: a.scopeType === 'COURSE_OFFERING' ? a.scopeId! : undefined,
                  }
                : hod
                  ? { course: { departmentId: dept! } }
                  : {},
          },
        },
        select: {
          publishedAt: true,
          component: {
            select: {
              id: true,
              name: true,
              courseOffering: { select: { course: { select: { code: true, departmentId: true } } } },
            },
          },
        },
      });
      const seen = new Set<string>();
      for (const m of marks) {
        const id = m.component.id + dateIST(m.publishedAt!);
        if (seen.has(id)) continue;
        seen.add(id);
        const course = m.component.courseOffering.course;
        live(id, course.code + ' · ' + m.component.name + ' results', 'MARKS_RESULTS', m.publishedAt!, {
          departmentId: course.departmentId,
          linkTo: '/assessments',
          programmeLevel: programme?.level,
        });
      }
    }
    if (!committee && !admin && auth.permissionSet.has('timetable:view_published')) {
      for (const slot of await dated(auth, q.from, q.to, q.departmentId)) {
        if (!slot.changeId) continue;
        const moved = slot.newDate && slot.newDate !== slot.date;
        const title =
          slot.code +
          ' · ' +
          (moved ? 'Moved to ' + slot.newDate : slot.cancelled ? 'Class cancelled' : 'Class change');
        live(slot.changeId + slot.date, title, 'INSTITUTE_EVENT', new Date(slot.date), {
          departmentId: slot.departmentId,
          location: slot.room,
          description: slot.teacher + ' · ' + slot.startTime + '–' + slot.endTime,
          linkTo: '/timetable?date=' + slot.date,
        });
      }
    }
    const items = entries
      .map((e) => {
        const { owner, ...safe } = e;
        return {
          ...safe,
          source: e.source ?? 'CALENDAR',
          programmeLevel:
            e.programmeLevel ?? (['UG', 'PG', 'PHD'].includes(e.audience) ? e.audience : null),
          canEdit: !e.source && !e.externalRefKey && mayEdit(e),
          departmentCode: departments.find((d) => d.id === e.departmentId)?.code,
        };
      })
      .filter(
        (e) =>
          e.startDate <= q.to &&
          e.endDate >= q.from &&
          (!q.departmentId || !e.departmentId || q.departmentId === e.departmentId) &&
          (!q.programmeLevel || !e.programmeLevel || q.programmeLevel === e.programmeLevel) &&
          (!q.category || q.category === 'ALL' || q.category === e.category) &&
          (q.source === 'ALL' || q.source === e.source) &&
          (!q.search ||
            [e.title, e.description, e.location]
              .join(' ')
              .toLowerCase()
              .includes(q.search.toLowerCase())),
      )
      .sort((a, b) =>
        (a.startDate + (a.startTime ?? '')).localeCompare(b.startDate + (b.startTime ?? '')),
      );
    res.set('Cache-Control', 'private, no-store');
    if (req.path === '/export.ics')
      return res.type('text/calendar').attachment('academic-calendar.ics').send(calendarFile(items));
    const context = [
      programme?.level === 'PHD' ? 'Ph.D. Scholar' : (programme?.level ?? a.roleName),
      departments.find((d) => d.id === dept)?.code,
    ]
      .filter(Boolean)
      .join(' · ');
    sendSuccess(res, {
      items,
      context,
      departments,
      semesters,
      canManage: central,
      canSync: admin,
      institute,
      departmentId: hod ? dept : null,
      summary: items.reduce<Record<string, number>>((counts, e) => {
        counts[e.category] = (counts[e.category] ?? 0) + 1;
        return counts;
      }, {}),
    });
  } catch (err) {
    next(err);
  }
});
export default router;
