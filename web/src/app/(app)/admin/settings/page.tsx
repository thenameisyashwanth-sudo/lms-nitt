import { SettingsForm } from "./form";
import { IntegratedPanel } from "@/components/lms/integrated";
import { PageHeader, Status } from "@/components/lms/page";
import { fmtRange } from "@/lib/dates";
import { campus } from "@/lib/integrations";
import { getSettings } from "@/lib/services/settings";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireAccess("settings", "write");
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <SettingsForm settings={await getSettings()} />
        {/* TODO(confirm): semesters are owned by the common database, so they are read only here. */}
        <IntegratedPanel title="Semesters" system="Common database" load={() => campus.listSemesters()}>{(list) => <ul className="divide-y text-sm">{list.map((s) => <li key={s.id} className="flex items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0"><span><span className="font-medium">{s.label}</span><span className="block text-muted-foreground">{fmtRange(s.startDate, s.endDate)}</span></span>{s.current && <Status tone="success">Current</Status>}</li>)}</ul>}</IntegratedPanel>
      </div>
    </>
  );
}
