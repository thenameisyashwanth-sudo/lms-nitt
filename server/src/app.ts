import attendance from './routes/attendance.routes.js';
import oneDay from './routes/oneDay.js';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { prisma } from './lib/prisma.js';
import { env } from './config/env.js';
import { sendSuccess } from './lib/response.js';
import { AppError, errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import academicYearsRoutes from './routes/academicYears.routes.js';
import assessmentsRoutes from './routes/assessments.routes.js';
import auditLogsRoutes from './routes/auditLogs.routes.js';
import authRoutes from './routes/auth.routes.js';
import courseOfferingsRoutes from './routes/courseOfferings.routes.js';
import coursesRoutes from './routes/courses.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import delegationsRoutes from './routes/delegations.routes.js';
import departmentsRoutes from './routes/departments.routes.js';
import directoryRoutes from './routes/directory.routes.js';
import enrolmentsRoutes from './routes/enrolments.routes.js';
import materialsRoutes from './routes/materials.routes.js';
import notificationsRoutes from './routes/notifications.routes.js';
import profileRoutes from './routes/profile.routes.js';
import programmesRoutes from './routes/programmes.routes.js';
import { phdRouter, projectsRouter } from './routes/projectsPhd.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import semestersRoutes from './routes/semesters.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import timetablesRoutes from './routes/timetables.routes.js';
import calendarRoutes from './routes/calendar.routes.js';
import usersRoutes from './routes/users.routes.js';

export const app = express();

if (env.TRUST_PROXY) {
  app.set('trust proxy', 1);
}

app.use(helmet());

const allowedOrigins = env.CORS_ORIGIN.split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new AppError(403, 'CORS_FORBIDDEN', `Origin ${origin} not allowed by CORS policy.`));
      }
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/api/v1/health', async (_req, res) => {
  try { await prisma.$queryRaw`SELECT 1`; } catch {
    res.status(503).json({ success: false, error: { code: 'DATABASE_UNAVAILABLE' } });
    return;
  }
  sendSuccess(res, {
    service: 'lms-nitt-api',
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/profile', profileRoutes);
app.use('/api/v1/departments', departmentsRoutes);
app.use('/api/v1/programmes', programmesRoutes);
app.use('/api/v1/academic-years', academicYearsRoutes);
app.use('/api/v1/semesters', semestersRoutes);
app.use('/api/v1/courses', coursesRoutes);
app.use('/api/v1/course-offerings', courseOfferingsRoutes);
app.use('/api/v1/enrolments', enrolmentsRoutes);
app.use('/api/v1/materials', materialsRoutes);
app.use('/api/v1/attendance',attendance);
app.use('/api/v1/timetables/one-day-alterations',oneDay);
app.use('/api/v1/timetables', timetablesRoutes);
app.use('/api/v1/calendar', calendarRoutes);
app.use('/api/v1/assessments', assessmentsRoutes);
app.use('/api/v1/projects', projectsRouter);
app.use('/api/v1/phd', phdRouter);
app.use('/api/v1/notifications', notificationsRoutes);
app.use('/api/v1/reports', reportsRoutes);
app.use('/api/v1/users', usersRoutes);
app.use('/api/v1/delegations', delegationsRoutes);
app.use('/api/v1/settings', settingsRoutes);
app.use('/api/v1/audit-logs', auditLogsRoutes);
app.use('/api/v1/student-records', (_req,res)=>{res.sendStatus(403)});
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/directory', directoryRoutes);

app.use(notFoundHandler);
app.use(errorHandler);
