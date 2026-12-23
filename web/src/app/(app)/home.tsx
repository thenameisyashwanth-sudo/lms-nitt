import "server-only";
import Link from "next/link";
import { EventList } from "@/components/lms/calendar-views";
import { DayLine } from "@/components/lms/day-line";
import { IntegratedPanel, attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, Figures, Meter, Panel, RowLink, Status, StatusOf, TextLink } from "@/components/lms/page";
import { Welcome } from "@/components/lms/welcome";
import { Button } from "@/components/ui/button";
import { getPhoto } from "@/lib/services/photo";
import { classOf, describeChange } from "@/lib/class-changes";
import { nowIst, today } from "@/lib/clock";
import { fmtDate, fmtDateTime, fmtLongDate } from "@/lib/dates";
import { campus, integrationModes, mis, misInLms, phd, timetable } from "@/lib/integrations";
import { getCalendar } from "@/lib/services/calendar";
import { currentSheet, upcomingEvents } from "@/lib/services/calendar-sheets";
import { visibleMaterials } from "@/lib/services/materials";
import { getSettings } from "@/lib/services/settings";
import { getStudentRecord, hasRole, myTimetable, type Viewer } from "@/lib/session";
import { dayTitle, nextTeachingDay, sessionKey, toDayItem } from "@/lib/sessions-view";
import { upcomingChanges } from "@/lib/services/class-changes";
import { store, type ClassChange } from "@/lib/store";

type P = { v: Viewer };
const MODE_LABEL = { mock: "Mock data", database: "Database", http: "Live" } as const;
const greet = () => { const h = Number(nowIst().time.slice(0, 2)); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const shortName = (v: Viewer) => (/^(Dr|Prof)\./.test(v.name) ? v.name : v.name === "LMS Administrator" ? v.name : v.name.split(" ")[0]);
async function Hello({ v, actions }: P & { actions?: React.ReactNode }) {
  const sheet = hasRole(v, "STUDENT") ? await currentSheet(v) : undefined;
  const number = sheet?.days.find((d) => d.date === today())?.workingDay;
  return <Welcome title={`${greet()}, ${shortName(v)}`} description={`${fmtLongDate(today())}${number ? `. Working day ${number} of ${sheet!.days.filter((d) => d.workingDay !== null).length}` : ""}`} actions={actions} name={v.name} photo={(await getPhoto(v)).url} />;
}

async function Upcoming({ v }: P) {
  const events = await upcomingEvents(v);
  return <Panel title="Coming up" action={<TextLink href="/calendar">Full calendar</TextLink>}><EventList compact events={events.slice(0, 5)} /></Panel>;
}
const Announcements = () => (
  <IntegratedPanel title="Announcements" system="Common database" load={() => campus.listAnnouncements()}>
    {(list) => list.length ? <ul className="divide-y">{list.map((a) => <li key={a.id} className="py-3 text-sm first:pt-0 last:pb-0"><p className="font-medium">{a.title}</p><p className="mt-0.5 text-muted-foreground">{a.body}</p><p className="mt-1 text-xs text-muted-foreground">{a.from}, {fmtDate(a.date)}</p></li>)}</ul> : <EmptyState title="No announcements" />}
  </IntegratedPanel>
);

async function Day({ v }: P) {
  const day = today();
  const faculty = hasRole(v, "FACULTY");
  return (
    <IntegratedPanel system="Timetable" title="Your day" className="mb-5" action={<TextLink href="/timetable">Full timetable</TextLink>} load={async () => {
      const t = await myTimetable(v);
      const next = t && (await nextTeachingDay(t, day));
      return next && { ...next, changes: (await upcomingChanges(t, day)).filter((c) => c.date === next.date || c.newDate === next.date) };
    }}>
      {(next) => <DayBody next={next} v={v} faculty={faculty} />}
    </IntegratedPanel>
  );
}
async function DayBody({ next, faculty, v }: P & { next: (NonNullable<Awaited<ReturnType<typeof nextTeachingDay>>> & { changes: ClassChange[] }) | null; faculty: boolean }) {
  if (!next) return <EmptyState title="No classes in the next two weeks" body="Your timetable shows them here once the semester starts." action={{ label: "Open the calendar", href: "/calendar" }} />;
  const { date: day, time } = nowIst();
  const live = next.date === day;
  const now = live ? next.sessions.find((s) => s.start <= time && time < s.end) : undefined;
  const upcoming = live ? next.sessions.find((s) => s.start > time) : next.sessions[0];
  const focus = now ?? upcoming;
  const drafts = faculty && live ? new Set((await store.attendanceDraft.find({ facultyId: v.misId ?? "", date: day })).map((d) => d.id)) : new Set<string>();
  const where = (s: typeof next.sessions[number]) => (faculty ? `${s.room}, ${s.classLabel}` : `${s.room}, ${s.facultyName}`);
  const moved = next.sessions.find((s) => s.movedFrom)?.movedFrom;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{!live ? dayTitle(next.date, day) : now ? `Now, until ${now.end}` : upcoming ? `Next, at ${upcoming.start}` : "Today"}</p>
          <p className="text-lg font-semibold">{focus ? `${focus.code} ${focus.name}` : "Classes are over for today"}</p>
          {focus && <p className="text-sm text-muted-foreground">{where(focus)}</p>}
          {moved && <p className="mt-1"><Status tone="brass">Running the classes of {fmtDate(moved)}</Status></p>}
        </div>
        {faculty && now && <Button asChild size="lg"><Link href={`/attendance-assistant/${sessionKey(now)}`}>{drafts.has(sessionKey(now)) ? "Edit attendance" : "Take attendance"}</Link></Button>}
      </div>
      {next.changes.length > 0 && <ul className="mb-4 space-y-1.5 text-sm">{next.changes.map((c) => <li key={c.id} className="rounded-md bg-brass-soft px-3 py-2 text-brass"><span className="font-semibold">{c.courseCode}, {fmtDate(c.date)}, {c.startTime}:</span> {describeChange(c)}</li>)}</ul>}
      <DayLine nowTime={time} live={live} items={next.sessions.map((s) => toDayItem(s, faculty ? s.classLabel.replace(", Semester ", " sem ").replace(", Section ", " ") : s.room, faculty && live ? { href: `/attendance-assistant/${sessionKey(s)}`, action: "Attendance", status: drafts.has(sessionKey(s)) ? "Saved" : undefined } : {}))} />
    </>
  );
}

export async function StudentHome({ v }: P) {
  const record = await attempt(() => getStudentRecord(v.misId ?? ""));
  if (record.error) return <><Hello v={v} /><Panel className="mb-5"><ErrorState system="Common database" message="We need it to know your programme. Your calendar still works." /></Panel><Upcoming v={v} /></>;
  const isPhd = (record.data?.programme ?? v.programme) === "PHD";
  const { lowAttendance } = await getSettings();
  const materials = (await visibleMaterials(v)).slice(0, 5);
  return (
    <>
      <Hello v={v} />
      {isPhd ? (
        <div className="mb-5 grid gap-5 lg:grid-cols-2">
          <Panel title="PhD workspace" source="PhD system"><p className="text-sm text-muted-foreground">Your milestones, reviews, reports and thesis forms are in the PhD system. It opens here, inside the LMS.</p><Button asChild className="mt-4"><Link href="/phd">Open PhD workspace</Link></Button></Panel>
          <IntegratedPanel title="Guide" system="Common database" load={() => campus.getDoctoralCommittee(v.misId ?? "")}>{(c) => <><p className="text-lg font-semibold">{c?.guide ?? "Not allotted yet"}</p><p className="mb-3 text-sm text-muted-foreground">{c ? `${c.committee.length} doctoral committee members` : "The Dean's office allots guides."}</p><TextLink href="/advisor">Guide and committee</TextLink></>}</IntegratedPanel>
        </div>
      ) : <Day v={v} />}
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-5">
          {!isPhd && (
            <IntegratedPanel title={misInLms ? "Attendance" : "Marks and attendance"} system="MIS" action={misInLms && <TextLink href="/attendance">Details</TextLink>} load={() => mis.getAttendance(v.misId ?? "")}>
              {(rows) => {
                const list = rows.map((r) => ({ ...r, pct: r.held ? Math.round((r.attended / r.held) * 100) : 100 })).sort((a, b) => a.pct - b.pct);
                const low = list.filter((r) => r.pct < lowAttendance);
                if (!list.length) return <EmptyState title="No attendance yet" body="It appears after your faculty update MIS." />;
                return (
                  <>
                    {low.length > 0 && <p role="status" className="mb-4 rounded-md bg-warning-soft px-3 py-2.5 text-sm text-warning"><strong className="font-semibold">Below {lowAttendance}%</strong> in {low.map((r) => `${r.code} (${r.pct}%)`).join(", ")}. Talk to your faculty advisor soon.</p>}
                    <ul className="space-y-3">{list.map((r) => <li key={r.offeringId} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm"><span className="truncate"><span className="font-medium">{r.code}</span> <span className="text-muted-foreground">{r.name}</span></span><span className={r.pct < lowAttendance ? "font-semibold text-warning" : "font-medium"}>{r.pct}%</span><span className="col-span-2"><Meter value={r.pct} low={lowAttendance} label={`${r.code} attendance`} /></span></li>)}</ul>
                    <p className="mt-3 text-xs text-muted-foreground">The line on each bar marks {lowAttendance}%.</p>
                  </>
                );
              }}
            </IntegratedPanel>
          )}
          <Panel title="Recent materials" action={<TextLink href="/materials">All materials</TextLink>}>
            {materials.length ? <ul className="divide-y">{materials.map((m) => <li key={m.id} className="py-2.5 text-sm first:pt-0 last:pb-0"><Link href={`/api/materials/${m.id}`} prefetch={false} className="font-medium hover:underline">{m.title}</Link><p className="text-muted-foreground">{m.courseCode}, {m.kind.toLowerCase()}, {fmtDate(m.updatedAt)}</p></li>)}</ul> : <EmptyState title="Nothing shared yet" body="New notes and slides from your courses appear here." />}
          </Panel>
        </div>
        <div className="space-y-5"><Upcoming v={v} /><Announcements /></div>
      </div>
    </>
  );
}

export async function FacultyHome({ v }: P) {
  const [pending, materials] = await Promise.all([store.attendanceDraft.find({ facultyId: v.misId ?? "", status: "Not yet in MIS" }, { orderBy: "date" }), store.material.find({ ownerId: v.id }, { orderBy: "updatedAt", desc: true, limit: 5 })]);
  return (
    <>
      <Hello v={v} />
      <Day v={v} />
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-5">
          <Panel title="Pending MIS updates" action={<TextLink href="/pending-mis">Open list</TextLink>}>
            {pending.length ? (
              <><p><span className="text-3xl font-semibold tabular-nums">{pending.length}</span> <span className="text-muted-foreground">draft {pending.length === 1 ? "session is" : "sessions are"} not in MIS yet. The oldest is from {fmtDate(pending[0].date)}.</span></p>
              <ul className="mt-3 divide-y">{pending.slice(0, 3).map((d) => <RowLink key={d.id} href={`/attendance-assistant/${d.id}`} end={<span>{d.absentees.length} absent</span>}><span className="font-medium">{d.courseCode}</span> <span className="text-muted-foreground">{fmtDate(d.date)}, {d.startTime}</span></RowLink>)}</ul></>
            ) : <EmptyState title="All caught up" body="Drafts you save in the attendance assistant wait here until you enter them in MIS." />}
          </Panel>
          <Panel title="Recent uploads" action={<TextLink href="/materials">Learning materials</TextLink>}>
            {materials.length ? <ul className="divide-y">{materials.map((m) => <RowLink key={m.id} href={`/materials?course=${encodeURIComponent(m.courseCode)}`} end={<StatusOf value={m.status} />}><span className="block font-medium">{m.title}</span><span className="block text-muted-foreground">{m.courseCode}, {fmtDate(m.updatedAt)}</span></RowLink>)}</ul> : <EmptyState title="No uploads yet" body="Share notes, slides or assignments with your classes." action={{ label: "Upload material", href: "/materials" }} />}
          </Panel>
        </div>
        <div className="space-y-5"><Upcoming v={v} /><Announcements /></div>
      </div>
    </>
  );
}

export async function HodHome({ v }: P) {
  const dept = v.departmentId ?? "";
  const [missed, requests] = await Promise.all([store.crRecord.find({ departmentId: dept, status: "Not taken" }, { orderBy: "date", desc: true, limit: 5 }), store.classChange.find({ departmentId: dept, status: "Requested" }, { orderBy: "date" })]);
  return (
    <>
      <Hello v={v} actions={<Button asChild><Link href="/department/reschedule">Reschedule a working day</Link></Button>} />
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-5">
          {requests.length > 0 && <Panel title="Class changes that need you" action={<TextLink href="/class-changes">All class changes</TextLink>}><ul className="divide-y">{requests.slice(0, 5).map((c) => <RowLink key={c.id} href="/class-changes" end={<StatusOf value={c.status} />}><span className="block font-medium">{classOf(c)}</span><span className="block text-muted-foreground">{describeChange(c)}. Asked by {c.requestedByName}</span></RowLink>)}</ul></Panel>}
          <IntegratedPanel title="Timetables that need you" system="Timetable" action={<TextLink href="/department/timetables">All timetables</TextLink>} load={() => timetable.listWorkflows(dept)}>
            {(all) => { const list = all.filter((w) => w.status === "Awaiting approval" || w.status === "Approved"); return list.length ? <ul className="divide-y">{list.map((w) => <RowLink key={w.classId} href={`/department/timetables?class=${encodeURIComponent(w.classId)}#${encodeURIComponent(w.classId)}`} end={<StatusOf value={w.status} />}><span className="block font-medium">{w.classLabel}</span><span className="block text-muted-foreground">Revision {w.revision}, updated {fmtDate(w.updatedOn)}</span></RowLink>)}</ul> : <EmptyState title="Nothing is waiting" body="New revisions from the Timetable team appear here." />; }}
          </IntegratedPanel>
          <Panel title="Classes reported as not taken" action={<TextLink href="/faculty-attendance">Faculty attendance</TextLink>}>
            {missed.length ? <ul className="divide-y">{missed.map((r) => <RowLink key={r.id} href={`/faculty-attendance?${new URLSearchParams({ status: "Not taken", course: r.courseCode, from: r.date, to: r.date })}`}><span className="block font-medium">{r.courseCode}, {r.facultyName}</span><span className="block text-muted-foreground">{fmtDate(r.date)}, {r.startTime}, {r.classLabel}{r.remark && `. ${r.remark}`}</span></RowLink>)}</ul> : <EmptyState title="No missed classes reported" />}
          </Panel>
        </div>
        <div className="space-y-5">
          <IntegratedPanel title="Department" system="Common database" action={<TextLink href="/department">Overview</TextLink>} load={async () => (await campus.listDepartmentStats()).find((d) => d.departmentId === dept)}>
            {(d) => d ? <dl className="grid grid-cols-2 gap-4 text-sm">{([["Faculty", d.faculty], ["BTech students", d.btech], ["MTech students", d.mtech], ["PhD scholars", d.phd], ["Courses", d.courses]] as const).map(([k, x]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="text-xl font-semibold tabular-nums">{x}</dd></div>)}</dl> : <EmptyState title="No figures for this department" />}
          </IntegratedPanel>
          <Upcoming v={v} />
        </div>
      </div>
    </>
  );
}

export async function DeanHome({ v }: P) {
  const { version } = await getCalendar();
  return (
    <>
      <Hello v={v} actions={<Button asChild><Link href="/calendar/upload">Upload calendar</Link></Button>} />
      <IntegratedPanel title="Institute" system="Common database" className="mb-5" action={<TextLink href="/institute">By department</TextLink>} load={() => campus.listDepartmentStats()}>
        {(list) => { const sum = (k: "faculty" | "btech" | "mtech" | "phd" | "courses") => list.reduce((t, d) => t + d[k], 0); return <Figures items={[{ label: "Departments", value: list.length }, { label: "Faculty", value: sum("faculty") }, { label: "BTech students", value: sum("btech") }, { label: "MTech students", value: sum("mtech") }, { label: "PhD scholars", value: sum("phd") }, { label: "Courses", value: sum("courses") }]} />; }}
      </IntegratedPanel>
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-5">
          <IntegratedPanel title="PhD scholars without a guide" system="Common database" action={<TextLink href="/guide-allotment">Allot guides</TextLink>} load={() => campus.listAllotments({ programme: "PHD" })}>
            {(all) => { const list = all.filter((a) => !a.guideId); return list.length ? <ul className="divide-y">{list.slice(0, 6).map((a) => <RowLink key={a.rollNo} href={`/guide-allotment?${new URLSearchParams({ status: "waiting", department: a.departmentId })}`} end={<span className="text-muted-foreground">{a.rollNo}, {a.departmentId}</span>}><span className="font-medium">{a.studentName}</span></RowLink>)}</ul> : <EmptyState title="Every scholar has a guide" />; }}
          </IntegratedPanel>
          <Panel title="Institute events" action={<TextLink href="/calendar/edit">Edit events</TextLink>}><p className="text-sm">{version ? <>Version {version.version} is live, published {fmtDateTime(version.publishedAt)}. <span className="text-muted-foreground">{version.note}</span></> : "No version is published yet."}</p></Panel>
        </div>
        <div className="space-y-5"><Upcoming v={v} /><Announcements /></div>
      </div>
    </>
  );
}

export async function AdminHome({ v }: P) {
  const [users, recent, health] = await Promise.all([store.user.find(), store.activity.find({}, { orderBy: "at", desc: true, limit: 8 }), Promise.all(([["Common database", campus, integrationModes.campus], ["Timetable", timetable, integrationModes.timetable], ["PhD system", phd, integrationModes.phd]] as const).map(async ([name, a, mode]) => ({ name, mode, ok: (await attempt(() => a.health())).data?.ok ?? false })))]);
  const count = (role: string) => users.filter((u) => u.active && u.roles.includes(role as never)).length;
  return (
    <>
      <Hello v={v} actions={<Button asChild><Link href="/admin/users">Manage users</Link></Button>} />
      <div className="mb-5"><Figures items={[{ label: "Active users", value: users.filter((u) => u.active).length, href: "/admin/users" }, { label: "Students", value: count("STUDENT") }, { label: "Faculty", value: count("FACULTY") }, { label: "HODs", value: count("HOD") }, { label: "Class Representatives", value: count("CR") }]} /></div>
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <Panel title="Latest activity" action={<TextLink href="/admin/activity">Full log</TextLink>}><ul className="divide-y">{recent.map((a) => <li key={a.id} className="py-2.5 text-sm first:pt-0 last:pb-0"><span className="font-medium">{a.userName}</span> {a.message}<span className="block text-xs text-muted-foreground">{fmtDateTime(a.at)}</span></li>)}</ul></Panel>
        <div className="space-y-5">
          <Panel title="Connected systems" action={<TextLink href="/admin/integrations">Details</TextLink>}><ul className="divide-y">{health.map((h) => <RowLink key={h.name} href="/admin/integrations" end={<span className="flex gap-2"><Status>{MODE_LABEL[h.mode]}</Status><Status tone={h.ok ? "success" : "danger"}>{h.ok ? "Responding" : "Not responding"}</Status></span>}><span className="font-medium">{h.name}</span></RowLink>)}{!misInLms && <RowLink href="/admin/integrations" end={<Status>Website link</Status>}><span className="font-medium">MIS</span></RowLink>}</ul></Panel>
          <Upcoming v={v} />
        </div>
      </div>
    </>
  );
}
