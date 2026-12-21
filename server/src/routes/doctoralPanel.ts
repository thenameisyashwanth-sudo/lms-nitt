import type { DoctoralPanel, Prisma } from '@prisma/client';
import type { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import type { AuthContext } from '../types/express.d.js';

type Tx = Prisma.TransactionClient;
type Scholar = {
  id: string;
  departmentId: string;
  doctoralPanel: DoctoralPanel | null;
  phdCommittees: { facultyId: string; committeeRole: string }[];
};

export function panelSummary(s: Scholar) {
  const p = s.doctoralPanel;
  const guideId = s.phdCommittees.find((m) => m.committeeRole === 'GUIDE')?.facultyId;
  const status = p?.constitutedAt
    ? 'CONSTITUTED'
    : !p && s.phdCommittees.length > (guideId ? 1 : 0)
      ? 'EXISTING'
      : p?.submittedAt
        ? 'SUBMITTED'
        : p?.returnReason
          ? 'RETURNED'
          : guideId
            ? 'ASSIGNED'
            : 'UNASSIGNED';
  return { status, guideId, revision: p?.revision ?? 0 };
}

const id = z.string().uuid();
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('assign'), guideId: id }).strict(),
  z
    .object({
      action: z.literal('submit'),
      chairId: id,
      internalIds: z.array(id).length(3),
      alliedIds: z.array(id).length(2),
    })
    .strict(),
  z
    .object({ action: z.literal('constitute'), internalIds: z.array(id).length(2), alliedId: id })
    .strict(),
  z.object({ action: z.literal('return'), reason: z.string().trim().min(1).max(500) }).strict(),
]);
const revision = z.number().int().nonnegative();
function denied(): never {
  throw new AppError(403, 'FORBIDDEN', 'You cannot perform this committee action.');
}
function conflict(): never {
  throw new AppError(409, 'PANEL_CHANGED', 'The committee has changed. Refresh the scholar record.');
}
function invalid(message: string): never {
  throw new AppError(400, 'INVALID_PANEL', message);
}

const active = { isActive: true, revokedAt: null };
function office(auth: AuthContext, departmentId: string) {
  return {
    dean: auth.assignments.some((a) => a.roleCode === 'DEAN_ACADEMICS' && a.scopeType === 'INSTITUTE'),
    hod: auth.assignments.some(
      (a) =>
        a.roleCode === 'HOD' &&
        (a.scopeType === 'INSTITUTE' || (a.scopeType === 'DEPARTMENT' && a.scopeId === departmentId)),
    ),
  };
}

export async function directory(tx: Tx, ids?: string[], departmentId?: string) {
  const faculty = await tx.facultyProfile.findMany({
    where: {
      departmentId,
      id: ids ? { in: ids } : undefined,
      user: {
        isActive: true,
        roleAssignments: { some: { ...active, role: { code: { in: ['FACULTY', 'HOD'] } } } },
      },
    },
    select: {
      id: true,
      userId: true,
      designation: true,
      departmentId: true,
      department: { select: { code: true } },
      user: { select: { fullName: true } },
    },
    orderBy: { user: { fullName: 'asc' } },
  });
  return faculty.map((f) => ({
    id: f.id,
    userId: f.userId,
    name: f.user.fullName,
    departmentId: f.departmentId,
    code: f.department.code,
    designation: f.designation,
    professor: /^professor\b/i.test(f.designation.trim()),
  }));
}

export async function appoint(
  tx: Tx,
  studentId: string,
  member: { id: string; userId: string },
  committeeRole: string,
) {
  await tx.phdScholarCommittee.create({ data: { studentId, facultyId: member.id, committeeRole } });
  const role = await tx.role.findUniqueOrThrow({ where: { code: 'FACULTY' } });
  const seat = {
    userId: member.userId,
    roleId: role.id,
    scopeType: 'PHD_COMMITTEE' as const,
    scopeId: studentId,
  };
  if (!(await tx.userRoleAssignment.findFirst({ where: { ...seat, ...active } }))) {
    await tx.userRoleAssignment.create({ data: seat });
  }
}

export function registerPanelRoutes(router: Router) {
  const path = '/scholars/:studentId/panel';
  router.get(path, authenticate, async (req, res, next) => {
    try {
      const studentId = id.parse(req.params.studentId);
      const auth = req.auth!;
      const s = await prisma.studentProfile.findFirst({
        where: { id: studentId, programme: { level: 'PHD' } },
        include: { doctoralPanel: true, phdCommittees: true },
      });
      if (!s) denied();
      const { dean, hod } = office(auth, s.departmentId);
      const { guideId, status } = panelSummary(s);
      const guide =
        guideId &&
        guideId === auth.user.facultyProfile?.id &&
        auth.assignments.some(
          (a) => a.roleCode === 'FACULTY' && a.scopeType === 'PHD_COMMITTEE' && a.scopeId === studentId,
        );
      if (!hod && !dean && !guide) denied();
      if (status === 'CONSTITUTED' || status === 'EXISTING') conflict();
      const p = s.doctoralPanel;
      const ids = p?.submittedAt && p.chairId ? [p.chairId, ...p.internalIds, ...p.alliedIds] : [];
      const people = await directory(
        prisma,
        ids.length ? ids : guide || (hod && status === 'UNASSIGNED') ? undefined : [],
        !guide && !ids.length ? s.departmentId : undefined,
      );
      sendSuccess(res, {
        ...panelSummary(s),
        people: people.map(({ userId, ...person }) => person),
        chairId: p?.chairId,
        internalIds: p?.internalIds,
        alliedIds: p?.alliedIds,
        reason: p?.returnReason,
      });
    } catch (e) {
      next(e);
    }
  });

  router.post(path, authenticate, async (req, res, next) => {
    try {
      const studentId = id.parse(req.params.studentId);
      const { revision: version, ...payload } = z.object({ revision }).passthrough().parse(req.body);
      const input = command.parse(payload);
      const auth = req.auth!;
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM student_profiles WHERE id = ${studentId} FOR UPDATE`;
        const s = await tx.studentProfile.findFirst({
          where: { id: studentId, programme: { level: 'PHD' }, user: { isActive: true } },
          include: { doctoralPanel: true, phdCommittees: true, user: { select: { fullName: true } } },
        });
        if (!s) throw new AppError(404, 'SCHOLAR_NOT_FOUND', 'Active scholar not found.');
        const { departmentId } = s;
        // Recheck authority after the scholar lock, including concurrent revocations.
        const grants = await tx.userRoleAssignment.findMany({
          where: {
            ...active,
            userId: auth.user.id,
            user: { isActive: true },
            id: { in: auth.assignments.map((a) => a.id) },
          },
          select: { id: true },
        });
        const { dean, hod } = office(
          { ...auth, assignments: auth.assignments.filter((a) => grants.some((g) => g.id === a.id)) },
          departmentId,
        );
        const { guideId, status, revision } = panelSummary(s);
        const p = s.doctoralPanel;
        const canSubmit = auth.user.facultyProfile?.id === guideId && auth.assignments.some(a =>
          a.scopeType === 'PHD_COMMITTEE' && a.scopeId === studentId && a.roleCode === 'FACULTY' &&
          grants.some(g => g.id === a.id));
        if (
          input.action === 'assign'
            ? !hod
            : input.action === 'submit'
              ? !guideId || !canSubmit
              : !dean
        )
          denied();
        if (version !== revision || (p && guideId !== p.guideId)) conflict();
        const info = s.user.fullName + ' (' + s.rollNumber + ')';
        const notify = async (users: string[], title: string, message: string) => {
          await tx.notification.createMany({
            data: [...new Set(users)].map((userId) => ({
              userId,
              title,
              message: info + ' — ' + message,
              module: 'ASSESSMENT',
              entityType: 'DoctoralPanel',
              entityId: studentId,
            })),
          });
        };
        if (input.action === 'assign') {
          if (status !== 'UNASSIGNED') conflict();
          const [person] = await directory(tx, [input.guideId], departmentId);
          if (!person) invalid('Choose an active faculty member from this department.');
          await appoint(tx, studentId, person, 'GUIDE');
          await tx.doctoralPanel.create({ data: { studentId, guideId: person.id, revision: 1 } });
          await notify([person.userId], 'Research guide appointment', 'Propose the doctoral committee.');
          await notify([s.userId], 'Research guide appointed', person.name + ' is your research guide.');
        } else {
          if (!guideId || s.phdCommittees.length !== 1) conflict();
          const [guide] = await directory(tx, [guideId]);
          if (
            !guide ||
            !(await tx.userRoleAssignment.findFirst({
              where: {
                ...active,
                userId: guide.userId,
                scopeType: 'PHD_COMMITTEE',
                scopeId: studentId,
                role: { code: 'FACULTY' },
              },
            }))
          )
            denied();
          if (input.action === 'submit') {
            if (status !== 'ASSIGNED' && status !== 'RETURNED') conflict();
            const { chairId, internalIds, alliedIds } = input;
            const ids = [chairId, ...internalIds, ...alliedIds];
            if (new Set([guideId, ...ids]).size !== 7)
              invalid('Choose six different nominees, excluding the guide.');
            const people = await directory(tx, ids);
            if (
              people.length !== 6 ||
              !people.find((f) => f.id === chairId)?.professor ||
              people.some(
                (f) =>
                  f.id !== chairId && internalIds.includes(f.id) !== (f.departmentId === departmentId),
              )
            )
              invalid(
                'Choose a Professor, three faculty from the scholar’s department and two from other departments.',
              );
            const recipients = await tx.userRoleAssignment.findMany({
              where: {
                ...active,
                user: { isActive: true },
                OR: [
                  { role: { code: 'DEAN_ACADEMICS' }, scopeType: 'INSTITUTE' },
                  { role: { code: 'HOD' }, scopeType: 'DEPARTMENT', scopeId: departmentId },
                ],
              },
              select: { userId: true, role: { select: { code: true } } },
            });
            const deans = recipients.filter(
              (a) => a.role.code === 'DEAN_ACADEMICS' && a.userId !== guide.userId,
            );
            if (!deans.length)
              throw new AppError(409, 'NO_DEAN', 'No independent Dean is available for selection.');
            const data = {
              guideId,
              chairId,
              internalIds,
              alliedIds,
              submittedAt: new Date(),
              revision: revision + 1,
              returnReason: null,
            };
            await tx.doctoralPanel.upsert({
              where: { studentId },
              create: { studentId, ...data },
              update: data,
            });
            await notify(
              deans.map((a) => a.userId),
              'Doctoral panel submitted',
              'Select two internal members and one allied member.',
            );
            await notify(
              recipients.filter((a) => a.role.code === 'HOD').map((a) => a.userId),
              'Doctoral panel sent to the Dean',
              'For information only. No approval required.',
            );
          } else {
            if (auth.user.id === guide.userId) denied();
            if (!p?.submittedAt || !p.chairId || status !== 'SUBMITTED') conflict();
            if (input.action === 'return') {
              await tx.doctoralPanel.update({
                where: { studentId },
                data: {
                  submittedAt: null,
                  chairId: null,
                  internalIds: [],
                  alliedIds: [],
                  returnReason: input.reason,
                  revision: { increment: 1 },
                },
              });
              await notify(
                [guide.userId],
                'Doctoral panel returned',
                'Review the Dean’s comments and resubmit.',
              );
            } else {
              const { internalIds, alliedId } = input;
              if (
                new Set(internalIds).size !== 2 ||
                internalIds.some((i) => !p.internalIds.includes(i)) ||
                !p.alliedIds.includes(alliedId)
              )
                invalid('Choose two different internal nominees and one allied nominee.');
              const selected = await directory(tx, [p.chairId, ...internalIds, alliedId]);
              if (
                selected.length !== 4 ||
                !selected.find((f) => f.id === p.chairId)?.professor ||
                selected.some(
                  (f) =>
                    f.id !== p.chairId &&
                    internalIds.includes(f.id) !== (f.departmentId === departmentId),
                )
              )
                invalid('A nominee is no longer eligible. Return the panel for revision.');
              for (const person of selected)
                await appoint(
                  tx,
                  studentId,
                  person,
                  person.id === p.chairId
                    ? 'CHAIRPERSON'
                    : person.id === alliedId
                      ? 'ALLIED_DEPT_MEMBER'
                      : 'SAME_DEPT_MEMBER',
                );
              await tx.doctoralPanel.update({
                where: { studentId },
                data: { constitutedAt: new Date(), revision: { increment: 1 } },
              });
              await notify(
                [s.userId, guide.userId, ...selected.map((f) => f.userId)],
                'Doctoral committee constituted',
                'The appointed members are listed in Projects & Ph.D.',
              );
            }
          }
        }
        await auditLog({
          req,
          tx,
          module: 'PHD',
          auditScope: 'ACADEMIC_WORKFLOW',
          departmentId,
          action: 'DOCTORAL_PANEL_' + input.action.toUpperCase(),
          entityType: 'DoctoralPanel',
          entityId: studentId,
          oldValue: { status, revision },
          newValue: { ...input, revision: revision + 1 },
        });
      });
      sendSuccess(res, { ok: true });
    } catch (e) {
      next(e);
    }
  });
}
