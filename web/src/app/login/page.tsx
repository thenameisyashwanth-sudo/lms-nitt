import Image from "next/image";
import { redirect } from "next/navigation";
import building from "@/assets/administrative-building.jpg";
import library from "@/assets/old-library.jpg";
import { demoLoginEnabled, ssoEnabled } from "@/auth";
import { signInAsDemo, signInWithGoogle } from "@/app/actions/session";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { portals } from "@/lib/integrations";
import { getViewer } from "@/lib/session";

export const metadata = { title: "Sign in" };

const DEMO = [
  ["106124007@nitt.edu", "Ananya Krishnan", "BTech student, third year"], ["106124012@nitt.edu", "Rahul Verma", "BTech student and Class Representative"], ["106123015@nitt.edu", "Karthik Subramanian", "BTech student, final year"],
  ["206125004@nitt.edu", "Sneha Kulkarni", "MTech student, project phase"], ["406124002@nitt.edu", "Arvind Ramanathan", "PhD scholar"], ["meena.raghavan@nitt.edu", "Dr. Meena Raghavan", "Faculty, CSE"],
  ["s.venkatesh@nitt.edu", "Dr. S. Venkatesh", "HOD and faculty, CSE"], ["dean.academics@nitt.edu", "Prof. Lakshmi Narayanan", "Dean (Academics)"], ["lms.admin@nitt.edu", "LMS Administrator", "Super user"],
];
const INSIDE = [
  ["Students", "Today’s classes, notes and slides from your courses, your faculty advisor, and the academic calendar with its working days."],
  ["Class Representatives", "Record whether each class was taken, moved or handled by a substitute."],
  ["Faculty", "Take attendance on your phone, share materials with a class, and keep track of what still has to go into MIS."],
  ["Heads of Department", "Approve timetables, move a working day, and allot project guides."],
  ["PhD scholars", "Milestones, guide and doctoral committee in one view."],
  ["Dean’s office", "Publish the academic calendar and allot guides to PhD scholars."],
];
const footerLink = "underline decoration-white/40 underline-offset-4 hover:decoration-white focus-visible:outline-white";

/** The front page of the LMS. Signed-out visitors land here, so signing in is part of the first screen. */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getViewer()) redirect("/");
  const { next, error } = await searchParams;
  const target = typeof next === "string" ? next : "/";
  return (
    <div className="flex min-h-dvh flex-col bg-card">
      <a href="#sign-in" className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to sign in</a>
      <header className="border-b">
        <div className="mx-auto flex max-w-[90rem] items-center gap-4 px-4 py-3 sm:px-8 lg:py-4">
          <BrandMark className="size-14 lg:size-18" />
          <p className="min-w-0 flex-1 leading-snug">
            <span lang="ta" className="block text-xs text-muted-foreground sm:text-sm">தேசிய தொழில்நுட்பக் கழகம், திருச்சிராப்பள்ளி</span>
            <span lang="hi" className="hidden text-sm text-muted-foreground sm:block">राष्ट्रीय प्रौद्योगिकी संस्थान, तिरुचिरापल्ली</span>
            <span className="block font-display text-base leading-tight font-semibold sm:text-xl">National Institute of Technology, Tiruchirappalli</span>
          </p>
          <nav aria-label="Institute websites" className="hidden gap-7 text-sm font-medium md:flex">
            <a href="https://www.nitt.edu/" className="underline-offset-4 hover:underline">Institute website</a>
            {portals.mis && <a href={portals.mis} className="underline-offset-4 hover:underline">MIS</a>}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <div className="mx-auto grid max-w-[90rem] lg:grid-cols-[minmax(0,1fr)_29rem]">
          <section className="relative flex flex-col lg:min-h-[40rem]">
            <Image src={building} alt="The administrative building of NIT Tiruchirappalli and its clock tower" priority placeholder="blur" sizes="(min-width: 1440px) 61rem, (min-width: 1024px) 65vw, 100vw" className="h-60 w-full object-cover object-[45%_40%] sm:h-80 lg:absolute lg:inset-0 lg:h-full" />
            <div className="relative bg-institute px-5 py-7 text-white sm:px-8 lg:mt-auto lg:max-w-[35rem] lg:px-10 lg:py-9">
              <h1 className="text-3xl leading-[1.12] font-semibold sm:text-4xl lg:text-[2.75rem]">Learning Management System</h1>
              <p className="mt-3 max-w-md text-base leading-relaxed text-white/90">Classes, materials, attendance and the academic calendar for everyone who studies and teaches here.</p>
            </div>
          </section>

          <section id="sign-in" aria-labelledby="sign-in-title" className="flex flex-col justify-center px-5 py-10 sm:px-8 lg:border-l lg:px-10">
            <h2 id="sign-in-title" className="font-display text-2xl font-semibold">Sign in</h2>
            <p className="mt-1 text-muted-foreground">Use your institute account, which ends in @nitt.edu.</p>
            {error && <p role="alert" className="mt-4 rounded-md bg-danger-soft px-4 py-3 text-sm text-destructive">That account cannot sign in here. Use your @nitt.edu account, or ask the LMS administrator to add you.</p>}
            {ssoEnabled ? (
              <form action={signInWithGoogle} className="mt-6"><input type="hidden" name="next" value={target} /><Button size="lg" className="h-12 w-full text-base">Continue with your institute account</Button></form>
            ) : (
              <p className="mt-5 rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">Institute sign-in is not set up on this server yet.</p>
            )}
            {demoLoginEnabled && (
              <div className="mt-7">
                <h3 className="font-semibold">Demo users</h3>
                <p className="mt-0.5 text-sm text-muted-foreground">Fictional people, for development only.</p>
                <ul className="mt-3 divide-y border-y">
                  {DEMO.map(([email, name, role]) => (
                    <li key={email}>
                      <form action={signInAsDemo}>
                        <input type="hidden" name="email" value={email} /><input type="hidden" name="next" value={target} />
                        <button className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] flex-wrap items-center justify-between gap-x-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"><span className="font-medium">{name}</span><span className="text-muted-foreground">{role}</span></button>
                      </form>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        <section aria-labelledby="inside-title" className="border-t bg-background">
          <div className="mx-auto grid max-w-[90rem] gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[1fr_26rem] lg:gap-16 lg:py-20">
            <div>
              <h2 id="inside-title" className="font-display text-2xl font-semibold sm:text-3xl">What you will find inside</h2>
              <dl className="mt-7 border-t">
                {INSIDE.map(([who, what]) => <div key={who} className="grid gap-x-8 gap-y-1 border-b py-4 sm:grid-cols-[13rem_1fr]"><dt className="font-semibold">{who}</dt><dd className="max-w-prose text-muted-foreground">{what}</dd></div>)}
              </dl>
              <p className="mt-6 max-w-prose text-sm text-muted-foreground">Marks and official attendance stay in MIS. The LMS takes you there when you need them.</p>
            </div>
            <Image src={library} alt="The old library building on campus, among trees" placeholder="blur" sizes="(min-width: 1024px) 26rem, 100vw" className="h-64 w-full rounded-lg object-cover object-[70%_60%] lg:h-full lg:max-h-[30rem]" />
          </div>
        </section>
      </main>

      <footer className="bg-[#12284b] text-sm text-white/85">
        <div className="mx-auto flex max-w-[90rem] flex-wrap justify-between gap-x-12 gap-y-6 px-5 py-9 sm:px-8">
          <address className="not-italic"><span className="block font-medium text-white">National Institute of Technology</span>Tiruchirappalli 620 015, Tamil Nadu, India</address>
          <p className="max-w-md text-white/75">Photographs: administrative building, <a href="https://www.nitt.edu/" className={footerLink}>nitt.edu</a>. Old library, <a href="https://commons.wikimedia.org/wiki/File:Old_library_at_NIT_Trichy.jpg" className={footerLink}>fakepunju</a>, resized, <a href="https://creativecommons.org/licenses/by-sa/2.0" className={footerLink}>CC BY-SA 2.0</a>.</p>
        </div>
      </footer>
    </div>
  );
}
