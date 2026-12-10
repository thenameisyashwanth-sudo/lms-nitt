import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Award,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Command,
  FileBarChart2,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { BrandCrest } from '@/components/ui/brand-crest';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import { canAccessAcademics, cn, formatRelativeTime, formatRolePill, formatScopeType } from '@/lib/utils';
import type { NotificationsResponse } from '@/types/lms';
import { CommandPalette } from './CommandPalette';

const ROUTE_LABELS: Record<string, string> = {
  '/': 'Dashboard',
  '/materials': 'Learning Materials',
  '/timetable': 'Timetable',
  '/assessments': 'Assessments & Marks',
  '/projects-phd': 'Projects & Ph.D.',
  '/academic-data': 'Academics',
  '/reports': 'Reports & Exports',
  '/admin/users': 'Users & Settings',
  '/audit-logs': 'Activity Logs',
  '/profile': 'My Profile',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    assignments,
    delegations,
    activeAssignment,
    setActiveAssignmentId,
    isDark,
    toggleDarkMode,
    logout,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [desktopCollapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    if (!notifOpen && !roleMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setRoleMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [notifOpen, roleMenuOpen]);

  const notificationsQuery = useQuery({
    queryKey: ['portal-notifications'],
    enabled: Boolean(user),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () =>
      (await apiRequest<NotificationsResponse>('/notifications?page=1&limit=25')).data,
  });

  const markOneReadMutation = useMutation({
    mutationFn: async (id: string) =>
      apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['portal-notifications'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: async () => apiRequest('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['portal-notifications'] });
    },
  });

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const notificationsList = notificationsQuery.data?.notifications ?? [];

  const activePerms = useMemo(() => {
    const set = new Set<string>(activeAssignment?.permissions ?? []);
    for (const d of delegations) {
      set.add(d.permissionCode);
    }
    return set;
  }, [activeAssignment, delegations]);

  const navItems = useMemo(() => {
    const items = [
      {
        to: '/',
        label: 'Dashboard',
        icon: LayoutDashboard,
        visible: true,
      },
      {
        to: '/materials',
        label: 'Learning Materials',
        icon: BookOpen,
        visible:
          activePerms.has('material:view_published') ||
          activePerms.has('material:view_metadata'),
      },
      {
        to: '/timetable',
        label: 'Timetable',
        icon: CalendarDays,
        visible: activePerms.has('timetable:view_published'),
      },
      {
        to: '/assessments',
        label: 'Assessments & Marks',
        icon: ClipboardCheck,
        visible:
          activePerms.has('marks:view_own_published') ||
          activePerms.has('marks:view_course') ||
          activePerms.has('assessment:export'),
      },
      {
        to: '/projects-phd',
        label: 'Projects & Ph.D.',
        icon: Award,
        visible:
          activeAssignment?.roleCode !== 'ADMIN' &&
          (activePerms.has('project:view_own_results') ||
            activePerms.has('project:schedule_review') ||
            activePerms.has('project:grade_review') ||
            activePerms.has('phd:view_own_evaluation') ||
            activePerms.has('phd:record_first_semester') ||
            activePerms.has('phd:record_comprehensive_viva')),
      },
      {
        to: '/academic-data',
        label: 'Academics',
        icon: Building2,
        visible: canAccessAcademics(activePerms),
      },
      {
        to: '/reports',
        label: 'Reports & Exports',
        icon: FileBarChart2,
        visible: activePerms.has('report:export_admin'),
      },
      {
        to: '/admin/users',
        label: 'Users & Settings',
        icon: ShieldCheck,
        visible:
          activePerms.has('user:view') ||
          activePerms.has('role:assign') ||
          activePerms.has('settings:view'),
      },
      {
        to: '/audit-logs',
        label: activeAssignment?.roleCode === 'FACULTY' ? 'My activity' : 'Activity Logs',
        icon: FileSearch,
        visible:
          activePerms.has('audit:view_own') ||
          activePerms.has('audit:view_department') ||
          activePerms.has('audit:view_academic') ||
          activePerms.has('audit:view_system'),
      },
    ];
    return items.filter((i) => i.visible);
  }, [activePerms, activeAssignment?.roleCode]);

  const currentBreadcrumb = ROUTE_LABELS[location.pathname] ?? 'Overview';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const collapsed = desktopCollapsed && !mobileOpen;
  const userInitials = user?.fullName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div className="institute-portal min-h-screen flex bg-canvas text-text-primary">
      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Left Collapsible Deep NITT Navy Sidebar */}
      <aside
        className={cn(
          'no-print fixed inset-y-0 left-0 z-40 flex flex-col bg-[#0B1F3A] text-slate-200 border-r border-slate-800/60 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:shrink-0',
          collapsed ? 'lg:w-[70px]' : 'lg:w-[248px]',
          mobileOpen ? 'w-[248px] translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        {/* Top Institutional Brand Area */}
        {collapsed ? (
          <div className="flex shrink-0 flex-col items-center gap-1.5 border-b border-white/10 py-2.5">
            <Link to="/" title="National Institute of Technology, Tiruchirappalli · LMS Portal">
              <BrandCrest
                className="h-9 w-9 rounded-full bg-white p-0.5"
                imgClassName="rounded-full object-contain"
                iconClassName="h-5 w-5 text-amber-400"
              />
            </Link>
            <button
              onClick={() => setCollapsed(false)}
              className="hidden lg:inline-flex shrink-0 h-7 w-7 items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="shrink-0 border-b border-white/15 px-4 pb-3 pt-4">
            <Link
              to="/"
              aria-label="National Institute of Technology, Tiruchirappalli ? LMS dashboard"
              className="flex items-center gap-3 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200"
            >
              <BrandCrest className="h-12 w-12" />
              <div>
                <div className="font-serif text-[19px] font-medium leading-[1.08] text-[#fffaf0]">
                  National Institute<br />of Technology
                </div>
                <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#e1c693]">
                  Tiruchirappalli
                </div>
              </div>
            </Link>
            <div className="mt-3 flex min-h-7 items-center justify-between gap-2 border-t border-[#c6ac78]/35 pt-2">
              <span className="text-xs font-medium text-slate-200">Learning Management System</span>
              <button
                onClick={() => setCollapsed(true)}
                className="hidden h-7 w-7 shrink-0 items-center justify-center rounded text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-200 lg:inline-flex"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Navigation Links */}
        <nav aria-label="Portal navigation" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3 [scrollbar-color:#40536a_transparent] [scrollbar-width:thin]">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                aria-current={active ? 'page' : undefined}
                aria-label={collapsed ? item.label : undefined}
                title={collapsed ? item.label : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-3 rounded-sm border-l-2 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#d7bd8d]',
                  collapsed ? 'justify-center px-0' : 'px-3',
                  active
                    ? 'border-[#c8aa74] bg-[#21354d] font-semibold text-[#fffaf0]'
                    : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
                )}
              >
                <Icon aria-hidden="true" strokeWidth={1.6} className={cn('h-4 w-4 shrink-0', active && 'text-[#e4cc9e]')} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <footer className="shrink-0 border-t border-[#a99470]/35 bg-[#091a30]">
          <div className={cn('flex items-center', collapsed ? 'flex-col gap-1 py-2' : 'gap-1 px-3 py-3')}>
            <Link
              to="/profile"
              onClick={() => setMobileOpen(false)}
              aria-label={`My profile, ${user?.fullName ?? 'account'}`}
              aria-current={location.pathname === '/profile' ? 'page' : undefined}
              title={collapsed ? 'My profile' : user?.email}
              className={cn(
                'group flex min-w-0 items-center rounded-sm p-1.5 hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#d7bd8d]',
                !collapsed && 'flex-1 gap-2.5',
                location.pathname === '/profile' && 'bg-white/[0.07]'
              )}
            >
              <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#eee5d3] font-serif text-sm font-semibold text-[#263547]">
                {userInitials}
              </span>
              {!collapsed && (
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold leading-tight text-[#fffaf0]">{user?.fullName}</span>
                  <span className="mt-1 flex items-center gap-1 text-[11px] text-[#cdbe9f]">
                    My profile <ChevronRight aria-hidden="true" className="h-3 w-3" />
                  </span>
                </span>
              )}
            </Link>
            <div className={cn(!collapsed && 'border-l border-white/15 pl-1.5')}>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
                className="flex min-h-10 min-w-9 flex-col items-center justify-center gap-1 rounded-sm px-1 text-slate-300 hover:bg-white/[0.06] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#d7bd8d]"
              >
                <LogOut aria-hidden="true" strokeWidth={1.6} className="h-4 w-4" />
                {!collapsed && <span className="text-[10px] leading-none">Sign out</span>}
              </button>
            </div>
          </div>
        </footer>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-3 bg-white border-b border-slate-200 dark:bg-canvas-surface dark:border-border px-4 lg:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-md p-1.5 text-text-secondary hover:bg-canvas-subtle"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Breadcrumbs */}
            <nav className="flex items-center gap-1.5 text-xs text-text-muted truncate">
              <span className="font-semibold text-[#0F294A] dark:text-[#38BDF8]">NITT</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium text-text-primary truncate">{currentBreadcrumb}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Command Palette Button */}
            <button
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:flex items-center gap-2 rounded-md border border-slate-200 dark:border-border bg-slate-50/70 dark:bg-canvas px-2.5 py-1.5 text-xs text-text-muted hover:border-slate-300 dark:hover:border-slate-700 hover:text-text-primary transition-colors"
            >
              <Command className="h-3.5 w-3.5" />
              <span>Find a page</span>
              <kbd className="rounded border border-slate-200 dark:border-border bg-white dark:bg-canvas-surface px-1 py-0.5 font-mono text-[10px]">
                Ctrl+K
              </kbd>
            </button>

            {/* Delegated Access Indicator */}
            {delegations.length > 0 && (
              <Badge variant="info" className="hidden md:inline-flex">
                <Zap className="h-3 w-3" />
                Acting Authority ({delegations.length})
              </Badge>
            )}

            {/* Role-Context Switcher Pill */}
            {activeAssignment && (
              <div className="relative">
                <button
                  onClick={() => {
                    setRoleMenuOpen((o) => !o);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-md border-l border-border px-3 py-1.5 text-xs font-medium text-[#0F294A] dark:text-slate-100 hover:bg-[#0F294A]/10 dark:hover:bg-[#38BDF8]/20 transition-colors"
                >
                  <span className="max-w-[85px] sm:max-w-[180px] truncate">{formatRolePill(activeAssignment)}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-text-muted shrink-0" />
                </button>

                {roleMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setRoleMenuOpen(false)}
                    />
                    <div className="fixed inset-x-3 top-14 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 mt-1.5 sm:w-80 z-40 rounded-xl border border-border bg-canvas-surface p-2 shadow-lg">
                      <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                        Switch Active Role ({assignments.length})
                      </div>
                      <div className="space-y-1">
                        {assignments.map((a) => {
                          const isSelected = a.id === activeAssignment.id;
                          return (
                            <button
                              key={a.id}
                              onClick={() => {
                                setActiveAssignmentId(a.id);
                                setRoleMenuOpen(false);
                              }}
                              className={cn(
                                'flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition-colors',
                                isSelected
                                  ? 'bg-[#0F294A]/10 text-[#0F294A] dark:bg-[#38BDF8]/15 dark:text-[#38BDF8]'
                                  : 'hover:bg-canvas-subtle'
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold">{a.roleName}</span>
                                <Badge variant={isSelected ? 'navy' : 'default'} className="text-[10px]">
                                  {formatScopeType(a.scopeType)}
                                </Badge>
                              </div>
                              <span className="mt-0.5 text-[11px] text-text-muted truncate">
                                {a.scopeLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {delegations.length > 0 && (
                        <div className="mt-2 border-t border-border pt-2 px-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#1D4ED8] dark:text-[#93C5FD]">
                            Active Delegated Permissions
                          </div>
                          {delegations.map((d) => (
                            <div key={d.id} className="mt-1 text-[11px] text-text-secondary">
                              <span className="font-mono font-medium">{d.permissionCode}</span> ·{' '}
                              {d.scopeLabel || formatScopeType(d.scopeType)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Live Notification Bell */}
            <button
              onClick={() => {
                setNotifOpen(true);
                setRoleMenuOpen(false);
              }}
              className="relative flex h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:bg-canvas-subtle hover:text-text-primary"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-semibold text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {/* Dark Mode Toggle */}
            <button
              onClick={toggleDarkMode}
              className="flex h-8 w-8 items-center justify-center rounded-md text-text-secondary hover:bg-canvas-subtle hover:text-text-primary"
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle dark mode"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main className="workspace min-w-0 flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      {/* Live Notification Center Slide-Over Drawer */}
      {notifOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Notifications"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setNotifOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-white dark:bg-canvas-surface shadow-2xl border-l border-slate-200 dark:border-border">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#0F294A] dark:text-[#38BDF8]" />
                <h2 className="text-sm font-semibold text-text-primary">Notifications</h2>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {unreadCount} new
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllReadMutation.mutate()}
                    disabled={markAllReadMutation.isPending}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#0F294A] dark:text-[#38BDF8] hover:bg-canvas-subtle"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="rounded-lg p-1.5 text-text-muted hover:bg-canvas-subtle"
                  aria-label="Close notifications"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border">
              {notificationsList.length === 0 ? (
                <div className="p-10 text-center text-xs text-text-muted">
                  You have no notifications yet.
                </div>
              ) : (
                notificationsList.map((n) => {
                  const targetRoute =
                    n.module === 'LEARNING_MATERIALS'
                      ? '/materials'
                      : n.module === 'TIMETABLE'
                      ? '/timetable'
                      : n.entityType === 'ProjectReview' || n.entityType === 'PhdEvaluation'
                      ? '/projects-phd'
                      : n.module === 'ASSESSMENT'
                      ? '/assessments'
                      : '/';

                  const ModIcon =
                    n.module === 'LEARNING_MATERIALS'
                      ? BookOpen
                      : n.module === 'TIMETABLE'
                      ? CalendarDays
                      : n.entityType === 'ProjectReview' || n.entityType === 'PhdEvaluation'
                      ? Award
                      : n.module === 'ASSESSMENT'
                      ? ClipboardCheck
                      : Bell;

                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        if (!n.isRead) {
                          markOneReadMutation.mutate(n.id);
                        }
                        setNotifOpen(false);
                        navigate(targetRoute);
                      }}
                      className={cn(
                        'flex w-full items-start gap-3 px-5 py-4 text-left transition-colors hover:bg-canvas-subtle/60',
                        !n.isRead && 'bg-amber-50/40 dark:bg-amber-950/15'
                      )}
                    >
                      <div
                        className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                          !n.isRead
                            ? 'bg-[#0B1F3A] text-white border-[#0B1F3A] dark:bg-[#38BDF8] dark:text-[#0B1120]'
                            : 'bg-canvas text-text-muted border-border'
                        )}
                      >
                        <ModIcon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              'text-xs leading-snug',
                              !n.isRead ? 'font-semibold text-text-primary' : 'font-medium text-text-secondary'
                            )}
                          >
                            {n.title}
                          </span>
                          <span className="font-mono text-[10px] text-text-muted shrink-0">
                            {formatRelativeTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-text-secondary leading-relaxed">
                          {n.message}
                        </p>
                      </div>
                      {!n.isRead && (
                        <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
