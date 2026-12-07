import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ToastProvider } from '@/context/ToastContext';
import { AcademicDataPage } from '@/pages/AcademicDataPage';
import { AdminUsersPage } from '@/pages/AdminUsersPage';
import { AssessmentsPage } from '@/pages/AssessmentsPage';
import { AuditLogsPage } from '@/pages/AuditLogsPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { LearningMaterialsPage } from '@/pages/LearningMaterialsPage';
import { LoginPage } from '@/pages/LoginPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { ProjectsPhdPage } from '@/pages/ProjectsPhdPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { TimetablePage } from '@/pages/TimetablePage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

function ProtectedRoute({
  children,
  requiredAnyPermissions,
}: {
  children: React.ReactNode;
  requiredAnyPermissions?: string[];
}) {
  const { user, isLoading, hasPermission } = useAuth();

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
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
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
                    <DashboardPage />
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
                element={<ProtectedRoute><ProjectsPhdPage /></ProtectedRoute>}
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
                  <ProtectedRoute>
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
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
