import { z } from 'zod';
export const day = z.string().date();
export const categories = z.enum([
  'SEMESTER_DATE',
  'EXAM_WINDOW',
  'PG_REVIEW',
  'BTP_HONOURS_REVIEW',
  'CR_MEETING',
  'MARKS_RESULTS',
  'PHD_MILESTONE',
  'GOVT_HOLIDAY',
  'INSTITUTE_EVENT',
]);
export const fields = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().max(1200).default(''),
  location: z.string().trim().max(150).default(''),
  category: categories,
  audience: z
    .enum(['ALL', 'STUDENTS_ALL', 'UG', 'PG', 'PHD', 'FACULTY', 'FACULTY_AND_HOD'])
    .default('ALL'),
  departmentId: z.string().uuid().nullable().default(null),
  semesterId: z.string().uuid().nullable().default(null),
  startDate: day,
  endDate: day,
  isAllDay: z.boolean().default(true),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  endTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
});
export const validate = fields.refine(
  (x) =>
    x.endDate >= x.startDate &&
    (x.isAllDay || !!(x.startTime && x.endTime && x.endDate + x.endTime > x.startDate + x.startTime)),
  'Check the start and end dates and times.',
);
export type Entry = z.infer<typeof fields> & {
  id: string;
  owner?: string;
  reference?: string;
  externalRefKey?: string;
  linkTo?: string;
  programmeLevel?: string | null;
  source?: string;
};
const schedule = 'https://www.nitt.edu/home/academics/schedule/';
const ug =
  schedule +
  'Academic%20Schedule%20%20B.Tech.%20%28III%2C%20V%2C%20and%20VII%29%20and%20B.Arch.%20%28III%2C%20V%2C%20VII%20and%20IX%29%20%20July%202026.pdf';
const pg =
  schedule +
  'Academic_Schedule_M.Tech.%2C_M.Arch.%2C_M.Sc.%2C_MA%20%28II%2CIV%29_and_MCA_%28II%2CIV%2CVI%29_January_2027_Session.pdf';
export const presets: Entry[] = [
  ['UG', 'EXAM_WINDOW', 'Theory final assessments', '2026-11-10', '2026-11-23'],
  ['FACULTY_AND_HOD', 'SEMESTER_DATE', 'Faculty vacation', '2026-12-02', '2026-12-28'],
  ['FACULTY_AND_HOD', 'SEMESTER_DATE', 'Faculty resume work', '2026-12-29'],
  ['UG', 'SEMESTER_DATE', 'January course registration in MIS', '2026-12-20', '2026-12-28'],
  ['PG', 'SEMESTER_DATE', 'Registration without fine', '2026-12-21', '2027-01-04'],
  ['PG', 'SEMESTER_DATE', 'PG classes begin', '2027-01-04'],
  ['PG', 'EXAM_WINDOW', 'Supplementary examinations', '2027-01-22', '2027-01-29'],
  ['PG', 'PG_REVIEW', 'Project phase II · First review', '2027-02-10', '2027-02-12'],
  ['PG', 'PG_REVIEW', 'Project phase II · Second review', '2027-03-16', '2027-03-18'],
].map(([audience, category, title, startDate, endDate = startDate]) => ({
  ...fields.parse({
    audience,
    category,
    title,
    startDate,
    endDate,
    description:
      audience === 'PG'
        ? 'January 2027 · M.Tech., M.Arch., M.Sc., MA and MCA continuing cohorts. Check programme applicability.'
        : 'July 2026 schedule · B.Tech. III, V, VII and B.Arch. III, V, VII, IX.',
  }),
  id: 'nitt-' + startDate,
  reference: audience === 'PG' ? pg : ug,
}));
// Reference dates stay separate from locally editable announcements.
export const januarySchedule: Entry[] = [
  ['SEMESTER_DATE', 'B.Tech. and B.Arch. reopen', '01-04'],
  ['CR_MEETING', 'Class committee · Course plan approval', '01-11'],
  ['BTP_HONOURS_REVIEW', 'Final-year preliminary review', '01-18', '01-20'],
  ['EXAM_WINDOW', 'Supplementary and reassessment exams', '01-21', '01-29'],
  ['EXAM_WINDOW', 'First assessment', '02-15', '02-17'],
  ['BTP_HONOURS_REVIEW', 'Final-year project · Review I', '02-22', '02-24'],
  ['CR_MEETING', 'Second class committee meeting', '02-26'],
  ['EXAM_WINDOW', 'Second assessment', '03-31', '04-02'],
  ['BTP_HONOURS_REVIEW', 'Final-year project · Review II', '04-05', '04-07'],
  ['CR_MEETING', 'Third class committee meeting', '04-13'],
  ['SEMESTER_DATE', 'Last day of classes', '04-21'],
  ['EXAM_WINDOW', 'Final laboratory assessments', '04-26', '04-28'],
  ['EXAM_WINDOW', 'Final theory assessments', '04-29', '05-11'],
].map(([category, title, start, end = start]) => ({
  ...fields.parse({
    category,
    title,
    startDate: '2027-' + start,
    endDate: '2027-' + end,
    audience: 'UG',
    description:
      'January 2027 · B.Tech. II, IV, VI, VIII and B.Arch. II, IV, VI, X. Project reviews apply to final-year students.',
  }),
  id: 'ug-2027-' + start,
  reference:
    schedule +
    'Academic_Schedule_B.Tech._%28II%2C_IV%2C_VI_and_VIII%29_and_B.Arch._%28II%2C_IV%2C_VI_and_X%29_January_2027_Session.pdf',
}));
export function holiday(date: string, name: string, remote = false): Entry {
  const id = 'in-' + date + '-' + name.toLowerCase().replace(/\s+/g, '-');
  return {
    ...fields.parse({
      title: name,
      category: 'GOVT_HOLIDAY',
      startDate: date,
      endDate: date,
      description:
        (remote
          ? 'Public holiday feed'
          : date.startsWith('2026')
            ? 'Central government calendar · Chennai'
            : 'Tamil Nadu Government Gazette') + '. Campus closure depends on the institute circular.',
    }),
    id,
    externalRefKey: id,
    reference: remote
      ? 'https://date.nager.at'
      : date.startsWith('2026')
        ? 'https://gstchennai.gov.in/wp-content/uploads/2025/12/CGEWCC-letter-dated-05.12.2025-regarding-List-of-Holiday-2026.pdf'
        : 'https://stationeryprinting.tn.gov.in/extraordinary/2026/437_Ex_II_1_2026.pdf',
  };
}
export const holidays = ['2026', '2027'].flatMap((year) =>
  [
    '01-26 Republic Day',
    '08-15 Independence Day',
    '10-02 Gandhi Jayanti',
    '12-25 Christmas',
    ...(year === '2026'
      ? [
          '01-15 Pongal',
          '03-21 Eid al-Fitr',
          '03-31 Mahavir Jayanti',
          '04-03 Good Friday',
          '05-01 Buddha Purnima',
          '05-28 Bakrid',
          '06-26 Muharram',
          '08-26 Milad-un-Nabi',
          '09-14 Vinayaka Chaturthi',
          '10-19 Maha Ashtami',
          '10-20 Dussehra',
          '11-08 Deepavali',
          '11-24 Guru Nanak Jayanti',
        ]
      : [
          '01-01 New Year’s Day',
          '01-15 Pongal',
          '01-16 Thiruvalluvar Day',
          '01-17 Uzhavar Thirunal',
          '01-22 Thai Poosam',
          '03-10 Eid al-Fitr',
          '03-26 Good Friday',
          '04-07 Telugu New Year',
          '04-14 Tamil New Year · Ambedkar Jayanti',
          '04-19 Mahavir Jayanti',
          '05-01 May Day',
          '05-17 Bakrid',
          '06-15 Muharram',
          '08-15 Milad-un-Nabi',
          '08-25 Krishna Jayanti',
          '09-04 Vinayaka Chaturthi',
          '10-08 Ayudha Puja',
          '10-09 Vijayadashami',
          '10-28 Deepavali',
        ]),
  ].map((row) => holiday(year + '-' + row.slice(0, 5), row.slice(6))),
);
export const dateIST = (d: Date) => new Date(d.getTime() + 19800000).toISOString().slice(0, 10);
export function calendarFile(items: Entry[]) {
  const compact = (d: Date) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const escape = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\r\n?|\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NITT//Academic Calendar//EN'];
  for (const e of items) {
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + encodeURIComponent(e.id) + '@lms.nitt.edu',
      'DTSTAMP:' + compact(new Date()),
      'SUMMARY:' + escape(e.title),
      'DESCRIPTION:' + escape(e.description),
      'LOCATION:' + escape(e.location),
    );
    if (e.isAllDay)
      lines.push(
        'DTSTART;VALUE=DATE:' + e.startDate.replaceAll('-', ''),
        'DTEND;VALUE=DATE:' + compact(new Date(Date.parse(e.endDate) + 86400000)).slice(0, 8),
      );
    else {
      lines.push('DTSTART:' + compact(new Date(e.startDate + 'T' + e.startTime + ':00+05:30')));
      if (e.endTime) lines.push('DTEND:' + compact(new Date(e.endDate + 'T' + e.endTime + ':00+05:30')));
    }
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR', '']
    .map((line) => {
      let result = '',
        size = 0;
      for (const c of line) {
        const bytes = Buffer.byteLength(c);
        if (size + bytes > 75) {
          result += '\r\n ';
          size = 1;
        }
        result += c;
        size += bytes;
      }
      return result;
    })
    .join('\r\n');
}
