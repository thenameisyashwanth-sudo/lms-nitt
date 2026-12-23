export type IllustrationKind =
  | 'santa'
  | 'diya'
  | 'pongal'
  | 'eid'
  | 'flag'
  | 'sparkle'
  | 'holiday'
  | 'exam'
  | 'review'
  | 'meeting'
  | 'results'
  | 'phd'
  | 'semester'
  | 'sunday';

export function resolveDayIllustration(
  events: { title: string; category: string }[],
  isSunday: boolean,
): { kind: IllustrationKind; caption: string } | null {
  const holiday = events.find((e) => e.category === 'GOVT_HOLIDAY');
  if (holiday) {
    const t = holiday.title.toLowerCase();
    if (t.includes('christmas') || t.includes('xmas')) return { kind: 'santa', caption: 'Christmas' };
    if (t.includes('diwali') || t.includes('deepavali') || t.includes('karthigai'))
      return { kind: 'diya', caption: 'Festival of Lights' };
    if (t.includes('pongal') || t.includes('sankranti') || t.includes('thai'))
      return { kind: 'pongal', caption: 'Harvest Festival' };
    if (t.includes('eid') || t.includes('ramzan') || t.includes('bakrid') || t.includes('milad') || t.includes('muharram'))
      return { kind: 'eid', caption: 'Holiday' };
    if (t.includes('republic') || t.includes('independence') || t.includes('gandhi'))
      return { kind: 'flag', caption: 'National Holiday' };
    if (t.includes('new year')) return { kind: 'sparkle', caption: 'New Year' };
    return { kind: 'holiday', caption: 'Holiday' };
  }

  const first = events[0];
  if (first) {
    switch (first.category) {
      case 'EXAM_WINDOW':
        return { kind: 'exam', caption: 'Exam Prep' };
      case 'PG_REVIEW':
      case 'BTP_HONOURS_REVIEW':
        return { kind: 'review', caption: 'Project Review' };
      case 'CR_MEETING':
        return { kind: 'meeting', caption: 'Meeting' };
      case 'MARKS_RESULTS':
        return { kind: 'results', caption: 'Results' };
      case 'PHD_MILESTONE':
        return { kind: 'phd', caption: 'Ph.D. Milestone' };
      case 'SEMESTER_DATE':
        return { kind: 'semester', caption: 'Academic Term' };
      default:
        return { kind: 'sparkle', caption: 'Institute Event' };
    }
  }

  if (isSunday) return { kind: 'sunday', caption: 'Sunday Rest' };
  return null;
}

export function DayIllustration({
  kind,
  className = 'w-6 h-6',
}: {
  kind: IllustrationKind;
  className?: string;
}) {
  switch (kind) {
    case 'santa':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <circle cx="18" cy="21" r="10" fill="#FDE6D8" />
          <path d="M8 18c0-6.5 4.8-12 11.5-12 4.2 0 7.5 2.4 9.5 5.5L26 17H8v1Z" fill="#E11D48" />
          <rect x="7" y="16" width="20" height="4.5" rx="2.25" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
          <circle cx="29" cy="12" r="3" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
          <path d="M11 23.5c1.5 4.5 12.5 4.5 14 0 0 4.5-3.2 7.5-7 7.5s-7-3-7-7.5Z" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
          <circle cx="14.5" cy="22.5" r="1.2" fill="#0F172A" />
          <circle cx="21.5" cy="22.5" r="1.2" fill="#0F172A" />
          <circle cx="18" cy="24.5" r="1.5" fill="#FB7185" />
        </svg>
      );
    case 'diya':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <g stroke="#FFD575" strokeWidth="1.4" strokeLinecap="round">
            <path d="M7 2v3m0 5v3M1.5 7.5h3m5 0h3M3 3.5l2 2m4 4 2 2m0-8-2 2m-4 4-2 2"/>
            <path d="M29 6v2m0 5v2m-4.5-4.5h2m5 0h2M26 7.5l1 1m4 4 1 1m0-6-1 1m-4 4-1 1"/>
          </g>
          <path d="M18 6c2.8 3.6 4.2 6.2 4.2 8.2a4.2 4.2 0 1 1-8.4 0c0-2 1.4-4.6 4.2-8.2Z" fill="#F59E0B" />
          <path d="M18 10c1.3 1.9 2 3.2 2 4.3a2 2 0 1 1-4 0c0-1.1.7-2.4 2-4.3Z" fill="#FEF08A" />
          <path d="M6 20h24c-1.5 6.5-6.2 10-12 10S7.5 26.5 6 20Z" fill="#EA580C" />
          <path d="M8 20h20l-2 3H10l-2-3Z" fill="#FDBA74" />
        </svg>
      );
    case 'pongal':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <circle cx="26" cy="9" r="4.5" fill="#F59E0B" />
          <path d="M10 17h16c1.5 2.5 2.5 5 2 7.8-.7 3.8-4.5 6.2-10 6.2s-9.3-2.4-10-6.2c-.5-2.8.5-5.3 2-7.8Z" fill="#C2410C" />
          <ellipse cx="18" cy="17" rx="8" ry="2.5" fill="#FEF3C7" />
          <path d="M14 16c0-2.5 2-4.5 4-4.5s4 2 4 4.5" fill="#FFFFFF" opacity="0.9" />
          <rect x="8.5" y="15.5" width="19" height="3" rx="1.5" fill="#F59E0B" />
        </svg>
      );
    case 'eid':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path d="M22.5 7.5a10.5 10.5 0 1 0 6.8 18.4 8.5 8.5 0 0 1-6.8-18.4Z" fill="#0D9488" />
          <path d="M26 11l1 2.2 2.4.3-1.8 1.6.5 2.4-2.1-1.2-2.1 1.2.5-2.4-1.8-1.6 2.4-.3L26 11Z" fill="#F59E0B" />
        </svg>
      );
    case 'flag':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="7" y="6" width="2.4" height="25" rx="1.2" fill="#475569" />
          <rect x="9.4" y="7" width="20" height="5" fill="#F97316" rx="1" />
          <rect x="9.4" y="12" width="20" height="5" fill="#FFFFFF" />
          <rect x="9.4" y="17" width="20" height="5" fill="#16A34A" rx="1" />
          <circle cx="19.4" cy="14.5" r="2" stroke="#1E3A8A" strokeWidth="1.2" />
        </svg>
      );
    case 'exam':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path d="M5 11c4-1.5 9-1 13 1.5 4-2.5 9-3 13-1.5v16c-4-1.5-9-1-13 1.5-4-2.5-9-3-13-1.5V11Z" fill="#FFE4E6" stroke="#E11D48" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M18 12.5v16" stroke="#E11D48" strokeWidth="1.8" />
          <path d="M8.5 16h5M8.5 20h5M22.5 16h5M22.5 20h4" stroke="#BE123C" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'review':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="7" width="24" height="16" rx="3" fill="#EDE9FE" stroke="#7C3AED" strokeWidth="1.8" />
          <path d="M12 29l6-6 6 6" stroke="#7C3AED" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11 17l4-4 3 3 5-5" stroke="#6D28D9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'meeting':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path d="M7 15h17v8a6 6 0 0 1-6 6h-5a6 6 0 0 1-6-6v-8Z" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.8" />
          <path d="M24 16.5h2.5a3 3 0 0 1 0 6H24" stroke="#D97706" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M12 11c0-1.5 1.5-2 1.5-3.5M18 11c0-1.5 1.5-2 1.5-3.5" stroke="#B45309" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'results':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <circle cx="18" cy="14" r="8" fill="#D1FAE5" stroke="#059669" strokeWidth="1.8" />
          <path d="M14 21l-2 9 6-3 6 3-2-9" fill="#A7F3D0" stroke="#059669" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M15 14l2 2 4-4" stroke="#047857" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'phd':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path d="M4 15l14-6 14 6-14 6-14-6Z" fill="#FAE8FF" stroke="#A21CAF" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M10 18v6.5c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V18" stroke="#A21CAF" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M30 16v7" stroke="#A21CAF" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'semester':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="8" width="24" height="21" rx="4" fill="#E0E7FF" stroke="#4338CA" strokeWidth="1.8" />
          <path d="M6 14.5h24M12 6v4M24 6v4" stroke="#4338CA" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="18" cy="21.5" r="2.5" fill="#4338CA" />
        </svg>
      );
    case 'sunday':
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path d="M21 8.5a9.5 9.5 0 1 0 6.5 16.4 7.5 7.5 0 0 1-6.5-16.4Z" fill="#E0E7FF" stroke="#6366F1" strokeWidth="1.6" />
          <path d="M23 10h4l-3.8 4H27" stroke="#6366F1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M27.5 6h2.8l-2.6 2.8h2.6" stroke="#818CF8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'sparkle':
    case 'holiday':
    default:
      return (
        <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
          <path d="M18 5l2.8 8.2L29 16l-8.2 2.8L18 27l-2.8-8.2L7 16l8.2-2.8L18 5Z" fill="#FFEDD5" stroke="#EA580C" strokeWidth="1.7" strokeLinejoin="round" />
          <circle cx="28" cy="8" r="2" fill="#F59E0B" />
        </svg>
      );
  }
}
