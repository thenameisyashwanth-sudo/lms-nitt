import { redirect } from "next/navigation";
import { demoLoginEnabled, ssoEnabled } from "@/auth";
import { signInAsDemo, signInWithGoogle } from "@/app/actions/session";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { getViewer } from "@/lib/session";

export const metadata = { title: "Sign in" };

const DEMO = [
  ["106124007@nitt.edu", "Ananya Krishnan", "BTech student, third year"], ["106124012@nitt.edu", "Rahul Verma", "BTech student and Class Representative"], ["106123015@nitt.edu", "Karthik Subramanian", "BTech student, final year with a project"],
  ["206125004@nitt.edu", "Sneha Kulkarni", "MTech student, project phase"], ["406124002@nitt.edu", "Arvind Ramanathan", "PhD scholar"], ["meena.raghavan@nitt.edu", "Dr. Meena Raghavan", "Faculty, CSE"],
  ["s.venkatesh@nitt.edu", "Dr. S. Venkatesh", "HOD and faculty, CSE"], ["dean.academics@nitt.edu", "Prof. Lakshmi Narayanan", "Dean (Academics)"], ["lms.admin@nitt.edu", "LMS Administrator", "Super user"],
];

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getViewer()) redirect("/");
  const { next, error } = await searchParams;
  const target = typeof next === "string" ? next : "/";
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(22rem,5fr)_7fr]">
      <section className="flex flex-col justify-between gap-10 bg-sidebar px-6 py-8 text-white sm:px-10 lg:py-12">
        <BrandMark className="size-14" />
        <div>
          <h1 className="text-3xl leading-tight font-semibold sm:text-4xl">Learning Management System</h1>
          <p className="mt-3 text-lg text-sidebar-foreground">National Institute of Technology, Tiruchirappalli</p>
        </div>
        <p className="max-w-sm text-sm text-sidebar-muted">Timetables, courses, materials and attendance in one place, for students, faculty and administrators.</p>
      </section>
      <section className="flex flex-col justify-center px-6 py-10 sm:px-10 lg:px-16">
        <div className="w-full max-w-2xl">
          <h2 className="text-2xl font-semibold">Sign in</h2>
          <p className="mt-1 text-muted-foreground">Use your institute account, which ends in @nitt.edu.</p>
          {error && <p role="alert" className="mt-4 rounded-md bg-danger-soft px-4 py-3 text-sm text-destructive">That account cannot sign in here. Use your @nitt.edu account, or ask the LMS administrator to add you.</p>}
          {ssoEnabled ? (
            <form action={signInWithGoogle} className="mt-6"><input type="hidden" name="next" value={target} /><Button size="lg" className="w-full sm:w-auto">Continue with your institute account</Button></form>
          ) : (
            <p className="mt-6 rounded-md border bg-card px-4 py-3 text-sm text-muted-foreground">Institute sign-in is not set up on this server yet.</p>
          )}
          {demoLoginEnabled && (
            <div className="mt-10">
              <h3 className="font-semibold">Demo users</h3>
              <p className="mt-1 text-sm text-muted-foreground">For development only. This list does not exist in a production build. The people are fictional.</p>
              <ul className="mt-4 divide-y overflow-hidden rounded-lg border bg-card sm:columns-1">
                {DEMO.map(([email, name, role]) => (
                  <li key={email}>
                    <form action={signInAsDemo}>
                      <input type="hidden" name="email" value={email} /><input type="hidden" name="next" value={target} />
                      <button className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-left text-sm hover:bg-accent focus-visible:-outline-offset-2"><span className="font-medium">{name}</span><span className="text-muted-foreground">{role}</span></button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
