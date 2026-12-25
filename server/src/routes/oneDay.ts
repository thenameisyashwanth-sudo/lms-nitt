import { Router } from 'express';
import { randomUUID } from 'node:crypto';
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
  officers,
  notify,
  deny,
  conflict,
  missing,
  decision,
  clock,
  Tx,
} from '../services/academicStore.js';
import { day, calendarFile, fields, holidays, type Entry } from './calendarData.js';
import type { AuthContext } from '../types/express.js';
import { AppError } from '../middleware/error.middleware.js';
const key = 'timetable_one_day_overrides_v1',
  queue = 'timetable_one_day_requests_v1';
const uuid = z.string().uuid();
const input = z.object({
  targetDate: day,
  originalEntryId: uuid.optional(),
  actionType: z.enum(['RESCHEDULE_SLOT', 'SWAP_ROOM', 'SUBSTITUTE_FACULTY', 'CANCEL_CLASS', 'FULL_DAY']),
  newDate: day.optional(),
  newStartTime: clock.optional(),
  newEndTime: clock.optional(),
  newRoomId: uuid.optional(),
  substituteFacultyId: uuid.optional(),
  reason: z.string().trim().min(1).max(500),
});
type Change = z.infer<typeof input> & {
  id: string;
  originalEntryId: string;
  departmentId: string;
  requesterId: string;
  status: string;
  reviewNote?: string;
  label: string;
};
const weekday = (d: string) => new Date(d).getUTCDay() || 7;
const monday = (d: string) => Date.parse(d) - (weekday(d) - 1) * 86400000;
async function load(tx: Tx) {
  const [slots, rooms, teachers, changes, synced, local] = await Promise.all([
    tx.timetableEntry.findMany({
      where: { draft: { status: 'PUBLISHED', semester: { isActive: true } } },
      include: {
        draft: { select: { departmentId: true, semesterId: true, semester: { select: {startDate:true,endDate:true} } } },
        courseOffering: {
          select: {
            course: { select: { id: true, code: true, title: true } },
            section: true,
            batchLabel: true,
            enrolments: {
              where: { isActive: true },
              select: { studentId: true, student: { select: { userId: true } } },
            },
          },
        },
        faculty: { select: { userId: true, user: { select: { fullName: true } } } },
        room: { select: { code: true } },
      },
    }),
    tx.room.findMany({ select: { id: true, code: true, building: true }, orderBy: { code: 'asc' } }),
    tx.facultyProfile.findMany({
      where: {
        user: {
          isActive: true,
          roleAssignments: {
            some: {
              role: { code: 'FACULTY' },
              scopeType: { in: ['DEPARTMENT', 'COURSE_OFFERING'] },
              isActive: true,
              revokedAt: null,
            },
          },
        },
      },
      select: { id: true, userId: true, user: { select: { fullName: true } } },
    }),
    read<Change>(tx, key),
    read<Entry>(tx, 'academic_calendar_holidays_v1'),
    read<Entry>(tx, 'academic_calendar_events_v1'),
  ]);
  const closures = [...holidays, ...synced, ...local].filter(e => e.category === 'GOVT_HOLIDAY');
  const scheduled = (slot: typeof slots[number], date: string) => {
    const { semester, departmentId } = slot.draft;
    return date >= semester.startDate.toISOString().slice(0,10)
      && date <= semester.endDate.toISOString().slice(0,10)
      && !closures.some(e => (!e.departmentId || e.departmentId === departmentId)
        && e.startDate <= date && date <= e.endDate);
  };
  return { slots, rooms, teachers, changes:changes.filter(c=>c.actionType==='FULL_DAY'), scheduled };
}
type State = Awaited<ReturnType<typeof load>>;
type Slot = State['slots'][number];
function effective(slot: Slot, c?: Change) {
  return {
    startTime: c?.newStartTime ?? slot.startTime,
    endTime: c?.newEndTime ?? slot.endTime,
    facultyId: c?.substituteFacultyId ?? slot.facultyId,
    roomId: c?.newRoomId ?? slot.roomId,
  };
}
function check(state: State, c: Change) {
  const slot = state.slots.find((s) => s.id === c.originalEntryId) ?? missing();
  if (slot.draft.departmentId !== c.departmentId || !state.scheduled(slot, c.targetDate) || slot.dayOfWeek !== weekday(c.targetDate))
    conflict('Select the published class date.');
  if (state.changes.some((t) => t.originalEntryId === slot.id && t.targetDate === c.targetDate))
    conflict('This class already has an approved change.');
  const next = effective(slot, c),
    date = c.newDate ?? c.targetDate;
  if (next.startTime >= next.endTime) conflict('Check the time range.');
  if (c.actionType === 'CANCEL_CLASS') return slot;
  if (
    (c.newRoomId && !state.rooms.some((r) => r.id === c.newRoomId)) ||
    (c.substituteFacultyId && !state.teachers.some((t) => t.id === c.substituteFacultyId))
  )
    missing();
  if (c.actionType !== 'FULL_DAY' && monday(c.targetDate) !== monday(date))
    conflict('Choose a date in the same week.');
  if (date === c.targetDate && JSON.stringify(next) === JSON.stringify(effective(slot)))
    conflict('Select a different date, time, room or instructor.');
  for (const other of state.slots) {
    const overrides = state.changes.filter((t) => t.originalEntryId === other.id);
    const occurrences: (Change | undefined)[] = overrides.filter(
      (t) => t.actionType !== 'CANCEL_CLASS' && (t.newDate ?? t.targetDate) === date,
    );
    if (
      other.dayOfWeek === weekday(date) && state.scheduled(other, date) &&
      !(other.id === slot.id && date === c.targetDate) &&
      !overrides.some((t) => t.targetDate === date)
    )
      occurrences.push(undefined);
    for (const prior of occurrences) {
      const existing = effective(other, prior);
      if (existing.startTime >= next.endTime || existing.endTime <= next.startTime) continue;
      if (existing.roomId === next.roomId) conflict('Room already occupied.');
      if (existing.facultyId === next.facultyId) conflict('Instructor already teaching.');
      const x = slot.courseOffering,
        y = other.courseOffering;
      if (
        (slot.draft.departmentId === other.draft.departmentId &&
          x.batchLabel?.trim().toLowerCase() === y.batchLabel?.trim().toLowerCase() &&
          x.section.toLowerCase() === y.section.toLowerCase()) ||
        x.enrolments.some((r) => y.enrolments.some((s) => s.studentId === r.studentId))
      )
        conflict('Batch, section or enrolled student clash.');
    }
  }
  return slot;
}
export async function dated(
  auth: AuthContext,
  from: string,
  to: string,
  departmentId?: string,
  state: State | undefined = undefined,
) {
  const a = active(auth);
  state ??= await load(prisma);
  const head = a.roleCode === 'HOD' && a.scopeType === 'DEPARTMENT' ? a.scopeId : null;
  const faculty = a.roleCode === 'FACULTY' ? auth.user.facultyProfile?.id : null;
  const student = a.roleCode === 'STUDENT' ? auth.user.studentProfile?.id : null;
  const office = ['DEAN_ACADEMICS', 'ADMIN'].includes(a.roleCode) && a.scopeType === 'INSTITUTE';
  if (!auth.permissionSet.has('timetable:view_published') || (!head && !faculty && !student && !office))
    deny();
  const entries = [];
  for (const slot of state.slots) {
    if (
      (departmentId && slot.draft.departmentId !== departmentId) ||
      (head && slot.draft.departmentId !== head)
    )
      continue;
    if (student && !slot.courseOffering.enrolments.some((r) => r.studentId === student)) continue;
    const changes = state.changes.filter((t) => t.originalEntryId === slot.id);
    for (let i = Date.parse(from); i <= Date.parse(to); i += 86400000) {
      const date = new Date(i).toISOString().slice(0, 10);
      const matches: (Change | undefined)[] = changes.filter(
        (c) => c.targetDate === date || c.newDate === date,
      );
      if (state.scheduled(slot,date) && weekday(date) === slot.dayOfWeek && !matches.some((c) => c?.targetDate === date))
        matches.push(undefined);
      for (const c of matches) {
        const original =
          slot.facultyId === faculty &&
          (a.scopeType !== 'COURSE_OFFERING' || a.scopeId === slot.courseOfferingId);
        if (faculty && !original && !(c && c.substituteFacultyId === faculty)) continue;
        const t = effective(slot, c);
        const cancelled =
          !!(original && c?.substituteFacultyId && c.substituteFacultyId !== faculty) ||
          c?.actionType === 'CANCEL_CLASS' ||
          !!(c?.newDate && c.targetDate === date && c.newDate !== date);
        entries.push({
          ...t,
          date,
          id: slot.id,
          changeId: c?.id,
          actionType: c?.actionType,
          targetDate: c?.targetDate,
          newDate: c?.newDate,
          cancelled,
          canRequest: false,
          departmentId: slot.draft.departmentId,
          semesterId: slot.draft.semesterId,
          courseOfferingId: slot.courseOfferingId,
          slotLabel: slot.slotLabel,
          code: slot.courseOffering.course.code,
          title: slot.courseOffering.course.title,
          section: slot.courseOffering.section,
          room: state.rooms.find((r) => r.id === t.roomId)?.code ?? slot.room.code,
          teacher:
            state.teachers.find((r) => r.id === t.facultyId)?.user.fullName ??
            slot.faculty.user.fullName,
        });
      }
    }
  }
  return entries.sort((x, y) => (x.date + x.startTime).localeCompare(y.date + y.startTime));
}
// Reuse the same dated occurrences for the dashboard while retaining its nested response.
export async function dashboardSchedule(auth: AuthContext, date: string) {
  const snapshot = await load(prisma);
  const rows = await dated(auth, date, date, undefined, snapshot);
  return rows.filter(s => !s.cancelled).map(s => {
    const slot = snapshot.slots.find(t => t.id === s.id)!;
    const instructor = snapshot.teachers.find(t => t.id === s.facultyId);
    return {
      id: s.id, dayOfWeek: weekday(date), startTime: s.startTime, endTime: s.endTime,
      slotLabel: s.slotLabel,
      courseOffering: { id: s.courseOfferingId, section: s.section, course: slot.courseOffering.course },
      faculty: { id: s.facultyId, user: { id: instructor?.userId ?? slot.faculty.userId, fullName: s.teacher } },
      room: snapshot.rooms.find(r => r.id === s.roomId),
    };
  });
}
const router = Router();
router.use(authenticate);
router.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!,
      a = active(auth);
    const { from, to, departmentId, semesterId, search } = z
      .object({ from: day, to: day, departmentId: uuid.optional(), semesterId: uuid.optional(),
        search: z.string().trim().max(150).transform(v => v.toLowerCase()).optional() })
      .refine((q) => q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) <= 31 * 86400000)
      .parse(req.query);
    const snapshot = await load(prisma);
    const entries = (await dated(auth, from, to, departmentId, snapshot)).filter(s =>
      (!semesterId || semesterId === s.semesterId) &&
      (!search || [s.code,s.title,s.teacher,s.room,s.section].some(value => value.toLowerCase().includes(search))));
    const overrides = entries.filter((e) => e.changeId);
    const actual = entries.filter((e) => !e.cancelled);
    if (req.query.format === 'ics')
      return res
        .attachment('classes.ics')
        .type('text/calendar')
        .send(
          calendarFile(
            actual.map((e) => ({
              ...fields.parse({
                title: e.code + ' · ' + e.title.slice(0, 100),
                description: e.teacher,
                category: 'INSTITUTE_EVENT',
                startDate: e.date,
                endDate: e.date,
                location: e.room,
                startTime: e.startTime,
                endTime: e.endTime,
                isAllDay: false,
              }),
              id: e.id + e.date,
            })),
          ),
        );
    if (req.query.format === 'csv')
      return res
        .attachment('classes.csv')
        .type('text/csv')
        .send(
          [
            'Date,Course,Start,End,Room,Faculty',
            ...actual.map((e) =>
              [e.date, e.code, e.startTime, e.endTime, e.room, e.teacher]
                .map((v) => '"' + v.replace(/^([=+@-])/, "'$1").replaceAll('"', '""') + '"')
                .join(','),
            ),
          ].join('\r\n'),
        );
    sendSuccess(res, {
      entries,
      overrides,
    });
  } catch (error) {
    next(error);
  }
});
router.post(['/request', '/direct', '/requests/:id/decision'], async (req, res, next) => {
  try {
    const auth = req.auth!,
      a = active(auth),
      actor = auth.user.id,
      request = req.path === '/request';
    if (
      request
        ? a.roleCode !== 'FACULTY' || !auth.user.facultyProfile
        : a.roleCode !== 'HOD' || a.scopeType !== 'DEPARTMENT' || !a.scopeId
    )
      deny();
    if (req.path !== '/direct' || req.body?.actionType !== 'FULL_DAY') deny();
    input.pick({targetDate:true,newDate:true,reason:true,actionType:true}).strict().parse(req.body);
    const result = await write(async (tx) => {
      const state = await load(tx);
      const requests = await read<Change>(tx, queue);
      const work: Change[] = [];
      if (req.params.id) {
        const item = requests.find((c) => c.id === req.params.id) ?? missing();
        if (item.departmentId !== a.scopeId || item.requesterId === actor) deny();
        if (item.status !== 'PENDING') conflict('Already reviewed.');
        const answer = decision.parse(req.body);
        item.status = answer.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
        item.reviewNote = answer.reviewNote;
        work.push(item);
      } else {
        const data = input.parse(req.body);
        const full = data.actionType === 'FULL_DAY';
        if (full && request) deny();
        if (
          (full && !data.newDate) ||
          (!full && !data.originalEntryId) ||
          (data.actionType === 'SUBSTITUTE_FACULTY' && !data.substituteFacultyId) ||
          (data.actionType === 'SWAP_ROOM' && !data.newRoomId) ||
          (data.actionType === 'RESCHEDULE_SLOT' && (!data.newStartTime || !data.newEndTime))
        )
          throw new AppError(400, 'INVALID', 'Complete the required class change details.');
        const slots = state.slots.filter((s) =>
          full
            ? state.scheduled(s, data.targetDate) && s.draft.departmentId === a.scopeId && s.dayOfWeek === weekday(data.targetDate)
            : s.id === data.originalEntryId,
        );
        if (!slots.length) missing();
        for (const slot of slots) {
          if (
            request
              ? slot.facultyId !== auth.user.facultyProfile?.id ||
                (a.scopeType === 'COURSE_OFFERING' && slot.courseOfferingId !== a.scopeId)
              : slot.draft.departmentId !== a.scopeId
          )
            deny();
          const { targetDate, reason, actionType } = data;
          work.push({
            targetDate,
            reason,
            actionType,
            newDate: full || actionType === 'RESCHEDULE_SLOT' ? data.newDate : undefined,
            newStartTime: actionType === 'RESCHEDULE_SLOT' ? data.newStartTime : undefined,
            newEndTime: actionType === 'RESCHEDULE_SLOT' ? data.newEndTime : undefined,
            newRoomId: ['SWAP_ROOM', 'RESCHEDULE_SLOT'].includes(actionType)
              ? data.newRoomId
              : undefined,
            substituteFacultyId:
              actionType === 'SUBSTITUTE_FACULTY' ? data.substituteFacultyId : undefined,
            id: randomUUID(),
            requesterId: actor,
            originalEntryId: slot.id,
            departmentId: slot.draft.departmentId,
            status: request ? 'PENDING' : 'APPROVED',
            label: slot.courseOffering.course.code + ' · ' + slot.startTime + '–' + slot.endTime,
          });
        }
      }
      for (const item of work) {
        if (item.status !== 'REJECTED') {
          const slot = check(state, item);
          if (
            req.params.id &&
            (slot.faculty.userId !== item.requesterId ||
              !state.teachers.some((t) => t.userId === item.requesterId))
          )
            conflict('The original instructor is no longer assigned.');
          if (request) {
            if (
              requests.some(
                (r) =>
                  r.status === 'PENDING' &&
                  r.targetDate === item.targetDate &&
                  r.originalEntryId === slot.id,
              )
            )
              conflict('A request is already pending.');
            requests.unshift(item);
            await notify(
              tx,
              await officers(tx, item.departmentId),
              'OneDayChange',
              item.id,
              'Class change requested',
              item.label + ' · ' + item.targetDate,
            );
          } else {
            state.changes.push(item);
            const recipients = [
              slot.faculty.userId,
              ...slot.courseOffering.enrolments.map((r) => r.student.userId),
            ];
            const substitute = state.teachers.find((t) => t.id === item.substituteFacultyId);
            if (substitute) recipients.push(substitute.userId);
            const next = effective(slot, item);
            const room = state.rooms.find(r => r.id === next.roomId)?.code ?? slot.room.code;
            const cancelled = item.actionType === 'CANCEL_CLASS';
            const course = slot.courseOffering.course.code;
            const original = item.targetDate + ' · ' + slot.startTime + '–' + slot.endTime;
            await notify(
              tx,
              recipients,
              'OneDayChange',
              item.id,
              course + (cancelled ? ' · Class cancelled' : ' · Class updated'),
              cancelled ? original : original + ' → ' + (item.newDate ?? item.targetDate) +
                ' · ' + next.startTime + '–' + next.endTime + ' · ' + room +
                (substitute ? ' · Substitute instructor: ' + substitute.user.fullName : ''),
            );
          }
        }
        if (item.status === 'REJECTED')
          await notify(
            tx,
            [item.requesterId],
            'OneDayChange',
            item.id,
            'Class change rejected',
            item.label + ' · ' + item.reviewNote,
          );
        await audit(tx, actor, 'OneDayChange', item.id, 'ONE_DAY_' + item.status, item.departmentId);
      }
      if (!request) await save(tx, key, state.changes, actor);
      if (request || req.params.id) await save(tx, queue, requests, actor);
      return work.length === 1 ? work[0] : { count: work.length };
    });
    sendSuccess(res, result, req.params.id ? 200 : 201);
  } catch (error) {
    next(error);
  }
});
export default router;
