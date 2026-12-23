import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { MarkStatus } from '@prisma/client';
import { z } from 'zod';
import { authenticate } from '../middleware/auth.middleware.js';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import {
  active,
  read,
  write,
  save,
  audit,
  deny,
  conflict,
  missing,
  clock,
  Tx,
} from '../services/academicStore.js';
import { dateIST, day } from './calendarData.js';
const input = z
  .object({
    date: day,
    startTime: clock,
    endTime: clock,
    slotLabel: z.string().trim().max(60).default(''),
    topic: z.string().trim().max(200).default(''),
    records: z
      .array(z.object({ studentId: z.string().uuid(), status: z.enum(['PRESENT', 'ABSENT']) }))
      .min(1),
    version: z.number().int().optional(),
  })
  .refine((s) => s.startTime < s.endTime, 'End time must follow start time.');
type Session = z.infer<typeof input> & { id: string; recordedAt?: string };
function stats(rows: Session[], id: string) {
  const records = rows.flatMap((s) => s.records.filter((r) => r.studentId === id));
  const attendedCount = records.filter((r) => r.status === 'PRESENT').length,
    totalSessions = records.length;
  const percentage = totalSessions ? Math.round((1000 * attendedCount) / totalSessions) / 10 : null;
  return {
    attendedCount,
    totalSessions,
    percentage,
    lowAttendance: 4 * attendedCount < 3 * totalSessions,
    needed: Math.max(0, 3 * totalSessions - 4 * attendedCount),
    margin: Math.max(0, Math.floor((4 * attendedCount) / 3) - totalSessions),
  };
}
function csv(value: string) {
  return '"' + value.replace(/^([\s]*[=+@-])/, "'$1").replaceAll('"', '""') + '"';
}
const router = Router();
router.use(authenticate);
router
  .route([
    '/offerings',
    '/offerings/:offeringId',
    '/offerings/:offeringId/export.csv',
    '/offerings/:offeringId/sessions',
    '/offerings/:offeringId/sessions/:sessionId',
  ])
  .all(async (req, res, next) => {
    try {
      const auth = req.auth!,
        a = active(auth),
        student = auth.user.studentProfile,
        faculty = auth.user.facultyProfile;
      const id = req.params.offeringId as string,
        key = 'attendance_offering_v1:' + id;
      const exporting = req.path.endsWith('/export.csv');
      const head=a.roleCode==='HOD' && a.scopeType==='DEPARTMENT' && !!a.scopeId;
      if(head && req.method!=='GET')deny();
      if (!head && !faculty && (!student || exporting || req.method !== 'GET')) deny();
      async function offerings(tx: Tx) {
        return tx.courseOffering
          .findMany({
            where: {
              id,
              semester: { isActive: true },
              ...(head?{course:{departmentId:a.scopeId!}}:student
                ? { enrolments: { some: { studentId: student.id, isActive: true } } }
                : { facultyAssignments: { some: { facultyId: faculty!.id } } }),
            },
            select: {
              id: true,
              section: true,
              facultyAssignments:{select:{faculty:{select:{user:{select:{fullName:true}}}}}},
              semester: { select: { name: true } },
              course: { select: { code: true, title: true, departmentId: true } },
              enrolments: {
                where: { isActive: true, studentId: student?.id },
                select: {
                  studentId: true,
                  student: { select: { rollNumber: true, user: { select: { fullName: true } } } },
                },
                orderBy: { student: { rollNumber: 'asc' } },
              },
            },
            orderBy: { course: { code: 'asc' } },
          })
          .then((rows) => rows.filter((o) => a.scopeType !== 'COURSE_OFFERING' || o.id === a.scopeId));
      }
      if (req.method !== 'GET') {
        if (
          !id ||
          !req.path.includes('/sessions') ||
          req.method !== (req.params.sessionId ? 'PATCH' : 'POST')
        )
          deny();
        const payload = input.parse(req.body);
        if (payload.date > dateIST(new Date())) {
          conflict('Attendance cannot be marked for a future date.');
        }
        const result = await write(async (tx) => {
          const [offering] = await offerings(tx);
          if (!offering) deny();
          const rows = await read<Session>(tx, key);
          const existing = req.params.sessionId
            ? (rows.find((s) => s.id === req.params.sessionId) ?? missing())
            : undefined;
          if (existing) {
            if (payload.version !== undefined && payload.version !== existing.version)
              conflict('This session was updated. Reload and try again.');
            const endSemPublished = await tx.studentMark.findFirst({
              where: {
                status: MarkStatus.PUBLISHED,
                component: { courseOfferingId: offering.id, isInternal: false },
              },
              select: { id: true },
            });
            if (endSemPublished) {
              conflict('Attendance cannot be edited after end-semester marks are published.');
            }
            if (existing.recordedAt) {
              const setting = await tx.lmsSetting.findUnique({
                where: { key: 'attendance_edit_window_days' },
              });
              const configured = Number(
                typeof setting?.value === 'object' &&
                  setting?.value !== null &&
                  'days' in setting.value
                  ? (setting.value as { days?: unknown }).days
                  : setting?.value,
              );
              const editDays = Number.isFinite(configured) && configured > 0 ? configured : 14;
              if (Date.now() - Date.parse(existing.recordedAt) > editDays * 86_400_000) {
                conflict(
                  `Attendance sessions can only be edited within ${editDays} days of recording.`,
                );
              }
            }
          }
          const roster = new Set(offering.enrolments.map((s) => s.studentId));
          const existingIds = new Set(existing?.records.map((r) => r.studentId) ?? []);
          const allowed = new Set([...roster, ...existingIds]);
          const ids = new Set(payload.records.map((r) => r.studentId));
          const validRoster =
            ids.size === payload.records.length &&
            (existing
              ? payload.records.every((r) => allowed.has(r.studentId)) &&
                ((ids.size === roster.size && [...roster].every((sid) => ids.has(sid))) ||
                  (ids.size === existingIds.size && [...existingIds].every((sid) => ids.has(sid))))
              : ids.size === roster.size && payload.records.every((r) => roster.has(r.studentId)));
          if (!validRoster)
            conflict('Mark each enrolled student exactly once.');
          if (
            rows.some(
              (s) =>
                s.id !== existing?.id &&
                s.date === payload.date &&
                ((s.startTime < payload.endTime && payload.startTime < s.endTime) ||
                  (payload.slotLabel && payload.slotLabel === s.slotLabel)),
            )
          )
            conflict('An attendance session already exists for this time or slot.');
          const session: Session = {
            ...payload,
            id: existing?.id ?? randomUUID(),
            version: (existing?.version ?? 0) + 1,
            recordedAt: existing?.recordedAt ?? new Date().toISOString(),
          };
          if (existing) {
            session.records.push(...existing.records.filter((r) => !ids.has(r.studentId)));
            rows[rows.indexOf(existing)] = session;
          } else rows.push(session);
          await save(tx, key, rows, auth.user.id);
          await audit(
            tx,
            auth.user.id,
            'Attendance',
            session.id,
            existing ? 'UPDATE_ATTENDANCE' : 'MARK_ATTENDANCE',
            offering.course.departmentId,
          );
          return { id: session.id };
        });
        return sendSuccess(res, result, req.params.sessionId ? 200 : 201);
      }
      const courses = await offerings(prisma);
      if (id && !courses.length) deny();
      const data = await Promise.all(
        courses.map(async (o) => {
          const sessions = (await read<Session>(prisma, 'attendance_offering_v1:' + o.id)).sort((a, b) =>
            (b.date + b.startTime).localeCompare(a.date + a.startTime),
          );
          const scores=head?o.enrolments.map(e=>stats(sessions,e.studentId)).filter(s=>s.totalSessions):[];
          const summary = {
            ...(head?{section:o.section,instructors:o.facultyAssignments.map(f=>f.faculty.user.fullName),lowCount:scores.filter(s=>s.lowAttendance).length,average:scores.length?Math.round(scores.reduce((sum,s)=>sum+s.attendedCount/s.totalSessions,0)*1000/scores.length)/10:null}:{}),
            id: o.id,
            label: o.course.code + ' · ' + o.course.title + ' · ' + o.section + ' · ' + o.semester.name,
            ...(student
              ? stats(sessions, student.id)
              : { totalSessions: sessions.length, enrolledCount: o.enrolments.length }),
          };
          if (!id) return summary;
          if (student)
            return {
              ...summary,
              sessions: sessions.flatMap(({ records, ...s }) =>
                records
                  .filter((r) => r.studentId === student.id)
                  .map((r) => ({ ...s, status: r.status })),
              ),
            };
          const roster = o.enrolments.map((r) => ({
            studentId: r.studentId,
            fullName: r.student.user.fullName,
            rollNumber: r.student.rollNumber,
            ...stats(sessions, r.studentId),
          }));
          return { ...summary, roster, sessions };
        }),
      );
      if (exporting) {
        const row = data[0];
        if (!('roster' in row) || !row.roster) deny();
        const sessions = row.sessions as Session[];
        const lines = [
          [
            'Roll number',
            'Name',
            ...sessions.map((s) => s.date + ' ' + s.startTime + '–' + s.endTime),
            'Attendance %',
          ],
          ...row.roster.map((r) => [
            r.rollNumber,
            r.fullName,
            ...sessions.map((s) => s.records.find((x) => x.studentId === r.studentId)?.status ?? ''),
            String(r.percentage ?? ''),
          ]),
        ];
        return res
          .attachment('attendance.csv')
          .type('text/csv')
          .send(lines.map((l) => l.map(csv).join(',')).join('\r\n'));
      }
      sendSuccess(res, id ? data[0] : data);
    } catch (error) {
      next(error);
    }
  });
export default router;
