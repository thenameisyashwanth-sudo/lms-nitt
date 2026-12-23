import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileBarChart2,
  FileSearch,
  LayoutDashboard,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  UserCircle,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/context/AuthContext';
import { canAccessAcademics, getProjectsModuleLabel } from '@/lib/utils';

interface CommandItem {
  id: string;
  label: string;
  section: string;
  keywords: string;
  icon: React.ReactNode;
  action: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const { user, assignments, activeAssignment, activePermissions, hasPermission, isDark, toggleDarkMode } = useAuth();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: 'nav-dashboard',
        label: 'Dashboard',
        section: 'Navigation',
        keywords: 'home overview dashboard',
        icon: <LayoutDashboard className="h-4 w-4" />,
        action: () => navigate('/'),
      },
      ...(canAccessAcademics(activePermissions)
        ? [
            {
              id: 'nav-academic',
              label: 'Academics (Departments, Programmes, Courses)',
              section: 'Navigation',
              keywords: 'academics departments programmes semesters courses offerings enrolments',
              icon: <Building2 className="h-4 w-4" />,
              action: () => navigate('/academic-data'),
            },
          ]
        : []),
      {
        id: 'nav-profile',
        label: 'My Profile & Appointments',
        section: 'Navigation',
        keywords: 'profile account identity roles appointments',
        icon: <UserCircle className="h-4 w-4" />,
        action: () => navigate('/profile'),
      },
    ];

    list.push({ id: 'nav-calendar', label: 'Academic Calendar', section: 'Navigation', keywords: 'dates holidays',
      icon: <BookOpen className="h-4 w-4" />, action: () => navigate('/academic-calendar') });
    if(activeAssignment?.roleCode==='HOD'||hasPermission('material:view_published')) list.push({id:'nav-attendance',label:'Attendance',section:'Navigation',keywords:'attendance register',icon:<CalendarDays className='h-4 w-4'/>,action:()=>navigate('/attendance')});
    if(hasPermission('material:view_published')||hasPermission('material:view_metadata')){
      list.splice(1,0,{
        id: 'nav-materials',
        label: 'Learning Materials',
        section: 'Navigation',
        keywords: 'materials notes slides lab manual pdf downloads',
        icon: <BookOpen className="h-4 w-4" />,
        action: () => navigate('/materials'),
      });
    }

    if (hasPermission('timetable:view_published')) {
      list.splice(2, 0, {
        id: 'nav-timetable',
        label: 'Timetable',
        section: 'Navigation',
        keywords: 'timetable schedule slots classes rooms calendar',
        icon: <CalendarDays className="h-4 w-4" />,
        action: () => navigate('/timetable'),
      });
    }

    if (
      hasPermission('marks:view_own_published') ||
      hasPermission('marks:view_course') ||
      hasPermission('assessment:export')
    ) {
      list.splice(3, 0, {
        id: 'nav-assessments',
        label: 'Assessments & Marks',
        section: 'Navigation',
        keywords: 'assessments marks results grades corrections cycle test',
        icon: <ClipboardCheck className="h-4 w-4" />,
        action: () => navigate('/assessments'),
      });
    }

    const projectsLabel = getProjectsModuleLabel(
      activeAssignment ?? assignments[0],
      user?.programme?.level
    );
    if (
      activeAssignment?.roleCode !== 'ADMIN' &&
      (hasPermission('project:view_own_results') ||
        hasPermission('project:schedule_review') ||
        hasPermission('project:grade_review') ||
        hasPermission('phd:view_own_evaluation') ||
        hasPermission('phd:record_first_semester') ||
        hasPermission('phd:record_comprehensive_viva'))
    ) {
      list.splice(4, 0, {
        id: 'nav-projects-phd',
        label: projectsLabel,
        section: 'Navigation',
        keywords:
          projectsLabel === 'Projects'
            ? 'projects reviews panel viva'
            : 'projects reviews panel phd doctoral viva comprehensive',
        icon: <Award className="h-4 w-4" />,
        action: () => navigate('/projects-phd'),
      });
    }

    if (hasPermission('report:export_admin')) {
      list.push({
        id: 'nav-reports',
        label: 'Reports & Exports',
        section: 'Administration',
        keywords: 'reports exports csv print institutional',
        icon: <FileBarChart2 className="h-4 w-4" />,
        action: () => navigate('/reports'),
      });
    }

    if (hasPermission('user:view') || hasPermission('settings:view')) {
      list.push({
        id: 'nav-users',
        label: 'Users & Settings',
        section: 'Administration',
        keywords: 'users roles assign revoke delegations settings',
        icon: <ShieldCheck className="h-4 w-4" />,
        action: () => navigate('/admin/users'),
      });
    }

    if (
      hasPermission('audit:view_own') ||
      hasPermission('audit:view_department') ||
      hasPermission('audit:view_academic') ||
      hasPermission('audit:view_system')
    ) {
      list.push({
        id: 'nav-audit',
        label: activeAssignment?.roleCode === 'FACULTY' ? 'My activity' : 'Activity Logs',
        section: 'Records',
        keywords: 'activity audit logs diff json history',
        icon: <FileSearch className="h-4 w-4" />,
        action: () => navigate('/audit-logs'),
      });
    }

    list.push({
      id: 'theme-toggle',
      label: isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
      section: 'Preferences',
      keywords: 'theme dark light appearance',
      icon: isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
      action: () => toggleDarkMode(),
    });

    return list;
  }, [activeAssignment, activePermissions, assignments, hasPermission, isDark, navigate, toggleDarkMode, user?.programme?.level]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [items, query]);

  const activeIndex = filtered.length > 0 ? Math.min(selectedIndex, filtered.length - 1) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 overflow-hidden max-w-xl" aria-label="Quick navigation">
        <DialogTitle className="sr-only">Quick navigation</DialogTitle>
        <div className="flex items-center border-b border-border pl-3.5 pr-14 min-h-14">
          <Search className="mr-2.5 h-4 w-4 text-text-muted shrink-0" />
          <input
            autoFocus
            aria-label="Search pages, academics, or actions"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (filtered.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev + 1) % filtered.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const chosen = filtered[activeIndex];
                if (chosen) {
                  chosen.action();
                  onOpenChange(false);
                }
              }
            }}
            placeholder="Search pages, academics, or actions..."
            className="min-w-0 flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
          />

        </div>
        <div className="max-h-72 overflow-y-auto p-2" role="listbox">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-text-muted">
              No matching pages or actions found.
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => {
                    item.action();
                    onOpenChange(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-sm text-text-primary transition-colors ${
                    index === activeIndex ? 'bg-canvas-subtle' : 'hover:bg-canvas-subtle'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-text-secondary">{item.icon}</span>
                    <span className="font-medium">{item.label}</span>
                  </div>
                  <span className="text-[11px] font-mono text-text-muted">{item.section}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
