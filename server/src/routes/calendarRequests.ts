import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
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
} from '../services/academicStore.js';
import { Entry, validate, presets } from './calendarData.js';
const key = 'academic_calendar_requests_v1',
  calendar = 'academic_calendar_events_v1';
type Proposal = {
  id: string;
  departmentId: string;
  requesterId: string;
  actionType: string;
  reason: string;
  before?: Entry;
  after?: Entry;
  status: string;
  reviewNote?: string;
  createdAt: string;
};
const router = Router();
router.route(['/', '/:id/decision']).all(async (req, res, next) => {
  try {
    const auth = req.auth!,
      a = active(auth),
      actor = auth.user.id;
    const dean = a.roleCode === 'DEAN_ACADEMICS' && a.scopeType === 'INSTITUTE';
    const department = a.roleCode === 'HOD' && a.scopeType === 'DEPARTMENT' ? a.scopeId : null;
    if (!dean && !department) deny();
    if (req.method === 'GET')
      return sendSuccess(
        res,
        (await read<Proposal>(prisma, key)).filter((r) => dean || r.departmentId === department),
      );
    if (req.method !== 'POST') deny();
    const result = await write(async (tx) => {
      const requests = await read<Proposal>(tx, key);
      const events = await read<Entry>(tx, calendar, presets);
      let item: Proposal;
      if (!req.params.id) {
        if (!department) deny();
        const input = z
          .object({
            actionType: z.enum(['ADD', 'UPDATE', 'REMOVE']),
            targetEventId: z.string().optional(),
            reason: z.string().trim().min(1).max(500),
            proposed: z.unknown(),
          })
          .parse(req.body);
        const before =
          input.actionType === 'ADD' ? undefined : events.find((e) => e.id === input.targetEventId);
        if (
          input.actionType !== 'ADD' &&
          (!before || before.departmentId !== department || before.category === 'GOVT_HOLIDAY')
        )
          deny();
        let after: Entry | undefined;
        if (input.actionType !== 'REMOVE') {
          const data = validate.parse(input.proposed);
          if (data.departmentId !== department || data.category === 'GOVT_HOLIDAY') deny();
          if (data.semesterId && !(await tx.semester.findUnique({ where: { id: data.semesterId } })))
            missing();
          after = { ...data, id: before?.id ?? randomUUID(), owner: 'DEAN_ACADEMICS' };
        }
        const duplicatePending = requests.some((r) => {
          if (r.status !== 'PENDING' || r.departmentId !== department) return false;
          if (input.actionType !== 'ADD') {
            const targetId = r.before?.id ?? r.after?.id;
            return r.actionType !== 'ADD' && !!before && targetId === before.id;
          }
          return (
            r.actionType === 'ADD' &&
            !!r.after &&
            !!after &&
            r.after.category === after.category &&
            r.after.startDate === after.startDate &&
            r.after.endDate === after.endDate &&
            r.after.title.trim().toLowerCase() === after.title.trim().toLowerCase()
          );
        });
        if (duplicatePending) {
          conflict(
            input.actionType === 'ADD'
              ? 'An identical calendar proposal is already awaiting Dean review.'
              : 'A pending change request already exists for this calendar event.',
          );
        }
        item = {
          id: randomUUID(),
          departmentId: department,
          requesterId: actor,
          actionType: input.actionType,
          reason: input.reason,
          before,
          after,
          status: 'PENDING',
          createdAt: new Date().toISOString(),
        };
        requests.unshift(item);
        await notify(
          tx,
          await officers(tx),
          'CalendarRequest',
          item.id,
          'Calendar change requested',
          (after ?? before)!.title,
        );
      } else {
        if (!dean) deny();
        item = requests.find((r) => r.id === req.params.id) ?? missing();
        if (item.status !== 'PENDING') conflict('Already reviewed.');
        if (item.requesterId === actor) deny();
        const answer = decision.parse(req.body);
        item.reviewNote = answer.reviewNote;
        item.status = answer.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
        if (item.status === 'APPROVED') {
          if (item.before) {
            const index = events.findIndex((e) => e.id === item.before!.id);
            if (index < 0 || JSON.stringify(events[index]) !== JSON.stringify(item.before))
              conflict('The event changed. Request a fresh proposal.');
            events.splice(index, 1);
          }
          if (item.after) events.push(item.after);
          await save(tx, calendar, events, actor);
        }
        await notify(
          tx,
          [item.requesterId],
          'CalendarRequest',
          item.id,
          'Calendar change ' + item.status.toLowerCase(),
          (item.after ?? item.before)!.title + ' ' + answer.reviewNote,
        );
      }
      await save(tx, key, requests, actor);
      await audit(
        tx,
        actor,
        'CalendarRequest',
        item.id,
        'CALENDAR_REQUEST_' + item.status,
        item.departmentId,
      );
      return item;
    });
    sendSuccess(res, result, req.params.id ? 200 : 201);
  } catch (error) {
    next(error);
  }
});
export default router;
