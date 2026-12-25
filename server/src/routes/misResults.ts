import { Router } from 'express';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';

export const misResults = Router();

misResults.get('/current', authenticate, async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const auth = req.auth!;
  const student = auth.user.studentProfile;
  const a = auth.activeAssignment ?? (auth.assignments.length === 1 ? auth.assignments[0] : undefined);
  if (!student || a?.roleCode !== 'STUDENT' ||
      !a.permissions.includes('marks:view_own_published')) {
    res.sendStatus(403);
    return;
  }
  if (Object.keys(req.query).length) {
    res.sendStatus(400);
    return;
  }
  if (env.NODE_ENV === 'production') {
    sendSuccess(res, { source: 'unavailable' });
    return;
  }
  try {
    // Replace this local projection with the approved MIS reader when available.
    const terms = await prisma.semester.findMany({
      where: { isActive: true, academicYear: { isCurrent: true } },
      take: 2, select: { id: true, name: true, academicYear: { select: { label: true } } }
    });
    if (terms.length !== 1) {
      sendSuccess(res, { source: 'sample', term: null, courses: [] });
      return;
    }
    const term = terms[0];
    const rows = await prisma.courseOffering.findMany({
      where: { semesterId: term.id, enrolments: { some: { studentId: student.id, isActive: true } } },
      orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
      select: {
        section: true, course: { select: { code: true, title: true } },
        assessmentComponents: {
          orderBy: { name: 'asc' },
          select: { name: true, maxMarks: true, marks: {
            where: { studentId: student.id, status: 'PUBLISHED', publishedAt: { lte: new Date() } },
            select: { marksObtained: true, isAbsent: true, publishedAt: true }
          } }
        }
      }
    });
    sendSuccess(res, {
      source: 'sample', term: term.name + ' · ' + term.academicYear.label,
      courses: rows.map(row => ({
        ...row.course, section: row.section,
        results: row.assessmentComponents.flatMap(({ name, maxMarks, marks }) =>
          marks.filter(m => m.isAbsent || m.marksObtained !== null).map(m => ({
            name, max: Number(maxMarks), score: m.isAbsent ? null : Number(m.marksObtained),
            published: m.publishedAt
          })))
      }))
    });
  } catch (error) { next(error); }
});
