"use client";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { saveUser, setUserActive } from "@/app/actions/admin";
import { Confirm } from "@/components/lms/confirm";
import { DataTable } from "@/components/lms/data-table";
import { fieldClass } from "@/components/lms/filters";
import { EmptyState, PageHeader, Panel, Status } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROLES, type Programme, type Role } from "@/lib/permissions";
import type { User } from "@/lib/store/types";
import { cn } from "@/lib/utils";

type Option = { id: string; label: string };
interface Refs { roleLabels: Record<Role, string>; departments: Option[]; classes: Option[] }
const COLUMNS = [{ key: "name", header: "Name" }, { key: "roles", header: "Roles" }, { key: "department", header: "Department", wide: true }, { key: "misId", header: "Roll no. or faculty id", wide: true }, { key: "status", header: "Status", wide: true }, { key: "action", header: "", sortable: false }];

function UserForm({ user, refs, onClose }: { user: User | null; refs: Refs; onClose: () => void }) {
  const [f, setF] = useState({ name: user?.name ?? "", email: user?.email ?? "", roles: user?.roles ?? ([] as Role[]), departmentId: user?.departmentId ?? "", misId: user?.misId ?? "", programme: user?.programme ?? ("" as Programme | ""), crClassId: user?.crClassId ?? "" });
  const [error, setError] = useState("");
  const [pending, run] = useAction();
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const has = (r: Role) => f.roles.includes(r);
  const select = (id: string, label: string, value: string, onChange: (v: string) => void, options: Option[]) => <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label><select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cn(fieldClass, "w-full")}><option value="">None</option>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></div>;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(""); run(() => saveUser({ ...f, id: user?.id, programme: has("STUDENT") && f.programme ? f.programme : null }), (r) => (r.ok ? onClose() : setError(r.error))); }}>
      <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="name">Name</Label><Input id="name" required value={f.name} onChange={(e) => set({ name: e.target.value })} /></div><div className="space-y-1.5"><Label htmlFor="email">Institute email</Label><Input id="email" type="email" required value={f.email} onChange={(e) => set({ email: e.target.value })} /></div></div>
      <fieldset><legend className="mb-2 text-sm font-medium">Roles</legend><div className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">{ROLES.map((r) => <label key={r} className="flex min-h-9 items-center gap-2.5 text-sm"><Checkbox checked={has(r)} onCheckedChange={(c) => set({ roles: c ? [...f.roles, r] : f.roles.filter((x) => x !== r) })} />{refs.roleLabels[r]}</label>)}</div><p className="mt-1 text-xs text-muted-foreground">A person can hold two, such as HOD and Faculty, or Student and CR.</p></fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {select("departmentId", "Department", f.departmentId, (departmentId) => set({ departmentId }), refs.departments)}
        <div className="space-y-1.5"><Label htmlFor="misId">Roll number or faculty id</Label><Input id="misId" value={f.misId} onChange={(e) => set({ misId: e.target.value })} /></div>
        {has("STUDENT") && select("programme", "Programme", f.programme, (p) => set({ programme: p as Programme | "" }), [{ id: "BTECH", label: "BTech" }, { id: "MTECH", label: "MTech" }, { id: "PHD", label: "PhD" }])}
        {has("CR") && select("crClassId", "Class represented", f.crClassId, (crClassId) => set({ crClassId }), refs.classes)}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button disabled={pending}>{user ? "Save changes" : "Add user"}</Button></DialogFooter>
    </form>
  );
}

export function UsersTable({ users, header, filters, ...refs }: Refs & { users: User[]; header: { title: string; description: string }; filters: React.ReactNode }) {
  const [open, setOpen] = useState<User | "new" | null>(null);
  const [pending, run] = useAction();
  const { roleLabels } = refs;
  const rows = useMemo(() => users.map((u) => ({
    id: u.id, values: { name: `${u.name} ${u.email}`, roles: u.roles.map((r) => roleLabels[r]).join(" "), status: u.active ? "Active" : "Deactivated", department: u.departmentId ?? "", misId: u.misId ?? "" },
    cells: {
      name: <><span className="font-medium">{u.name}</span><span className="block text-xs wrap-anywhere text-muted-foreground">{u.email.split("@")[0]}<wbr />@{u.email.split("@")[1]}</span></>, roles: <span className="flex flex-wrap gap-1">{u.roles.map((r) => <Status key={r} tone={r === "STUDENT" || r === "FACULTY" ? "neutral" : "info"}>{roleLabels[r]}</Status>)}</span>,
      department: u.departmentId, misId: u.misId, status: <Status tone={u.active ? "success" : "danger"}>{u.active ? "Active" : "Deactivated"}</Status>,
      action: <span className="flex justify-end gap-1 max-md:flex-col"><Button size="sm" variant="outline" aria-label={`Edit ${u.name}`} onClick={() => setOpen(u)}>Edit</Button>{u.active ? <Confirm danger title={`Deactivate ${u.name}?`} body="They are signed out at once and cannot sign in. Their records stay. You can activate them again." action="Deactivate" onConfirm={() => run(() => setUserActive(u.id, false))} trigger={<Button size="sm" variant="ghost" disabled={pending} aria-label={`Deactivate ${u.name}`}>Deactivate</Button>} /> : <Button size="sm" variant="ghost" disabled={pending} aria-label={`Activate ${u.name}`} onClick={() => run(() => setUserActive(u.id, true))}>Activate</Button>}</span>,
    },
  })), [users, roleLabels, pending, run]);
  return (
    <>
      <PageHeader {...header} actions={<Button onClick={() => setOpen("new")}><Plus /> Add user</Button>} />
      {filters}
      <Panel flush><DataTable caption="Users" search="Search by name, email or number" columns={COLUMNS} rows={rows} empty={<EmptyState title="No users match" body="Clear the filters to see everyone." />} /></Panel>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>{open === "new" ? "Add user" : "Edit user"}</DialogTitle><DialogDescription>They sign in with their institute account. No password is stored here.</DialogDescription></DialogHeader>{open && <UserForm user={open === "new" ? null : open} refs={refs} onClose={() => setOpen(null)} />}</DialogContent></Dialog>
    </>
  );
}
