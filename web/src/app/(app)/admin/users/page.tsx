import { UsersTable } from "./users";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { cleanParams } from "@/lib/exports/reports";
import { campus } from "@/lib/integrations";
import { ROLES } from "@/lib/permissions";
import { ROLE_LABEL, requireAccess } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Users and roles" };

export default async function Users({ searchParams }: PageProps<"/admin/users">) {
  await requireAccess("users");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const [all, refs] = await Promise.all([store.user.find({}, { orderBy: "name" }), attempt(async () => ({ departments: await campus.listDepartments(), classes: await campus.listClasses() }))]);
  const users = all.filter((u) => (!q.user || u.id === q.user) && (!q.role || u.roles.includes(q.role as never)) && (!q.department || u.departmentId === q.department) && (!q.status || u.active === (q.status === "active")));
  const departments = (refs.data?.departments ?? []).map((d) => ({ id: d.id, label: d.name }));
  return (
    <UsersTable users={users} roleLabels={ROLE_LABEL} departments={departments} classes={(refs.data?.classes ?? []).map((c) => ({ id: c.id, label: c.label }))} header={{ title: "Users and roles", description: `${all.filter((u) => u.active).length} active of ${all.length}` }}
      filters={<Filters className="mb-5" fields={[{ name: "role", label: "Role", type: "select", options: ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] })) }, { name: "department", label: "Department", type: "select", options: departments.map((d) => ({ value: d.id, label: d.label })) }, { name: "status", label: "Status", type: "select", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Deactivated" }] }]} />} />
  );
}
