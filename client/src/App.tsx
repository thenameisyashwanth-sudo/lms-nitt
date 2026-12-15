import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ToastProvider } from '@/context/ToastContext';
import { canAccessAcademics } from '@/lib/utils';
import { confirmNavigationIfDirty } from '@/lib/unsavedGuard';
const AcademicDataPage = React.lazy(() => import('@/pages/AcademicDataPage').then(module => ({ default: module.AcademicDataPage })));
const AdminUsersPage = React.lazy(() => import('@/pages/AdminUsersPage').then(module => ({ default: module.AdminUsersPage })));
const AssessmentsPage = React.lazy(() => import('@/pages/AssessmentsPage').then(module => ({ default: module.AssessmentsPage })));
const AuditLogsPage = React.lazy(() => import('@/pages/AuditLogsPage').then(module => ({ default: module.AuditLogsPage })));
const StudentRecords = React.lazy(() => import('@/pages/StudentRecords'));
function Home() {
  const { activeAssignment } = useAuth();
  return ['DIRECTOR','REGISTRAR'].includes(activeAssignment?.roleCode ?? '') ? <StudentRecords /> : <DashboardPage />;
}
const DashboardPage = React.lazy(() => import('@/pages/DashboardPage').then(module => ({ default: module.DashboardPage })));
const LearningMaterialsPage = React.lazy(() => import('@/pages/LearningMaterialsPage').then(module => ({ default: module.LearningMaterialsPage })));
const LoginPage = React.lazy(() => import('@/pages/LoginPage').then(module => ({ default: module.LoginPage })));
const ProfilePage = React.lazy(() => import('@/pages/ProfilePage').then(module => ({ default: module.ProfilePage })));
const ProjectsPhdPage = React.lazy(() => import('@/pages/ProjectsPhdPage').then(module => ({ default: module.ProjectsPhdPage })));
const ReportsPage = React.lazy(() => import('@/pages/ReportsPage').then(module => ({ default: module.ReportsPage })));
const TimetablePage = React.lazy(() => import('@/pages/TimetablePage').then(module => ({ default: module.TimetablePage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

let currentBrowserHistoryIndex: number | null =
  typeof window !== 'undefined' && typeof window.history.state?.idx === 'number'
    ? window.history.state.idx
    : null;
let ignoreNextBrowserPop = false;

if (typeof window !== 'undefined') {
  window.addEventListener(
    'popstate',
    (event) => {
      const nextIndex = typeof event.state?.idx === 'number' ? event.state.idx : null;
      if (ignoreNextBrowserPop) {
        ignoreNextBrowserPop = false;
        currentBrowserHistoryIndex = nextIndex;
        return;
      }

      const delta =
        currentBrowserHistoryIndex !== null && nextIndex !== null
          ? nextIndex - currentBrowserHistoryIndex
          : currentBrowserHistoryIndex === null && nextIndex !== null
            ? 1
            : -1;

      if (!confirmNavigationIfDirty()) {
        event.stopImmediatePropagation();
        ignoreNextBrowserPop = true;
        window.history.go(-delta);
        return;
      }

      currentBrowserHistoryIndex = nextIndex;
    },
    true
  );
}

function BrowserNavigationGuard() {
  const location = useLocation();

  useEffect(() => {
    currentBrowserHistoryIndex =
      typeof window.history.state?.idx === 'number' ? window.history.state.idx : null;
  }, [location.key]);

  return null;
}

function ProtectedRoute({
  children,
  requiredAnyPermissions,
  requireAcademicsAccess,
  disallowAdminRole,
}: {
  children: React.ReactNode;
  requiredAnyPermissions?: string[];
  requireAcademicsAccess?: boolean;
  disallowAdminRole?: boolean;
}) {
  const { user, isLoading, hasPermission, activePermissions, activeAssignment } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-text-secondary text-sm font-mono">
        Verifying institutional session...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (disallowAdminRole && activeAssignment?.roleCode === 'ADMIN') {
    return <Navigate to="/" replace />;
  }

  if (requireAcademicsAccess && !canAccessAcademics(activePermissions)) {
    return <Navigate to="/" replace />;
  }

  if (
    requiredAnyPermissions &&
    requiredAnyPermissions.length > 0 &&
    !requiredAnyPermissions.some((p) => hasPermission(p))
  ) {
    return <Navigate to="/" replace />;
  }

  return <AppShell>{children}</AppShell>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <BrowserNavigationGuard />
              <React.Suspense fallback={<p role="status" className="p-6">Loading page...</p>}>
                <Routes>
                  <Route
                    path="/login"
                    element={
                      <PublicOnlyRoute>
                        <LoginPage />
                      </PublicOnlyRoute>
                    }
                  />
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <Home />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/materials"
                    element={
                      <ProtectedRoute
                        requiredAnyPermissions={['material:view_published', 'material:view_metadata']}
                      >
                        <LearningMaterialsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/timetable"
                    element={
                      <ProtectedRoute requiredAnyPermissions={['timetable:view_published']}>
                        <TimetablePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/assessments"
                    element={
                      <ProtectedRoute
                        requiredAnyPermissions={[
                          'marks:view_own_published',
                          'marks:view_course',
                          'assessment:export',
                        ]}
                      >
                        <AssessmentsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/projects-phd"
                    element={
                      <ProtectedRoute
                        disallowAdminRole
                        requiredAnyPermissions={[
                          'project:view_own_results',
                          'project:schedule_review',
                          'project:grade_review',
                          'phd:view_own_evaluation',
                          'phd:record_first_semester',
                          'phd:record_comprehensive_viva',
                        ]}
                      >
                        <ProjectsPhdPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/reports"
                    element={
                      <ProtectedRoute requiredAnyPermissions={['report:export_admin']}>
                        <ReportsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/academic-data"
                    element={
                      <ProtectedRoute requireAcademicsAccess>
                        <AcademicDataPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/users"
                    element={
                      <ProtectedRoute
                        requiredAnyPermissions={['user:view', 'role:assign', 'settings:view']}
                      >
                        <AdminUsersPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/audit-logs"
                    element={
                      <ProtectedRoute
                        requiredAnyPermissions={[
                          'audit:view_own',
                          'audit:view_department',
                          'audit:view_academic',
                          'audit:view_system',
                        ]}
                      >
                        <AuditLogsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute>
                        <ProfilePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </React.Suspense>
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
