import Image from "next/image";
import { redirect } from "next/navigation";
import building from "@/assets/administrative-building.jpg";
import library from "@/assets/central-library.jpg";
import sign from "@/assets/institute-sign.jpg";
import lectureHall from "@/assets/logos-lecture-hall.jpg";
import gate from "@/assets/main-gate.jpg";
import { demoLoginEnabled, ssoEnabled } from "@/auth";
import { signInAsDemo, signInWithGoogle } from "@/app/actions/session";
import { BrandMark } from "@/components/brand";
import { CampusSlider, type Slide } from "@/components/campus-slider";
import { SiteFooter } from "@/components/site-footer";
import { Button } from "@/components/ui/button";
import { portals } from "@/lib/integrations";
import { getViewer } from "@/lib/session";

export const metadata = { title: "Sign in" };

const DEMO = [
  ["106124007@nitt.edu", "Ananya Krishnan", "BTech student, third year"], ["106124012@nitt.edu", "Rahul Verma", "BTech student and Class Representative"], ["106123015@nitt.edu", "Karthik Subramanian", "BTech student, final year"],
  ["206125004@nitt.edu", "Sneha Kulkarni", "MTech student, project phase"], ["406124002@nitt.edu", "Arvind Ramanathan", "PhD scholar"], ["meena.raghavan@nitt.edu", "Dr. Meena Raghavan", "Faculty, CSE"],
  ["s.venkatesh@nitt.edu", "Dr. S. Venkatesh", "HOD and faculty, CSE"], ["dean.academics@nitt.edu", "Prof. Lakshmi Narayanan", "Dean (Academics)"], ["lms.admin@nitt.edu", "LMS Administrator", "Super user"],
];
const CAMPUS: Slide[] = [
  { src: library, name: "Central Library", alt: "The Central Library, behind its fountain and garden", crop: "object-[50%_30%]" },
  { src: gate, name: "Main gate", alt: "The main gate with the institute’s name in Tamil, Hindi and English, and the road to the clock tower", crop: "object-[50%_60%]" },
  { src: lectureHall, name: "Logos lecture hall complex", alt: "The entrance of the Logos lecture hall complex, among trees", crop: "object-[48%_50%]" },
  { src: sign, name: "Institute entrance", alt: "The institute’s name on the entrance wall, with the clock tower behind", crop: "object-[50%_62%]" },
];

/** The front page of the LMS. Signed-out visitors land here, so signing in is part of the first screen. */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getViewer()) redirect("/");
  const { next, error } = await searchParams;
  const target = typeof next === "string" ? next : "/";
  return (
    <div className="flex min-h-dvh flex-col border-t-4 border-t-institute bg-card">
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
        <div className="mx-auto grid max-w-[90rem] gap-x-14 gap-y-8 px-5 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-center lg:py-10">
          <div className="relative h-56 overflow-hidden rounded-2xl shadow-photo sm:h-88 lg:h-[34rem]">
            <Image src={building} alt="The administrative building of NIT Tiruchirappalli and its clock tower" priority placeholder="blur" sizes="(min-width: 1440px) 56rem, (min-width: 1024px) 62vw, 100vw" fill className="object-cover object-[45%_36%]" />
            <div aria-hidden className="vignette absolute inset-0" />
          </div>
          <section id="sign-in" aria-labelledby="page-title">
            <h1 id="page-title" className="text-[2rem] leading-[1.15] font-semibold sm:text-[2.5rem]">Learning Management System</h1>
            <p className="mt-3 text-muted-foreground">For students, faculty and departments of the institute.</p>
            {error && <p role="alert" className="mt-5 rounded-md bg-danger-soft px-4 py-3 text-sm text-destructive">That account cannot sign in here. Use your @nitt.edu account, or ask the LMS administrator to add you.</p>}
            {ssoEnabled ? (
              <form action={signInWithGoogle} className="mt-7">
                <input type="hidden" name="next" value={target} />
                <Button size="lg" className="h-12 w-full bg-institute text-base text-white hover:bg-institute/90">Sign in with your institute account</Button>
                <p className="mt-3 text-sm text-muted-foreground">Your account ends in @nitt.edu. Other accounts are not accepted.</p>
              </form>
            ) : (
              <p className="mt-7 border-l-4 border-institute bg-muted px-4 py-3 text-sm">Institute sign-in is not connected on this server yet.{demoLoginEnabled && <> <a href="#demo" className="font-medium underline underline-offset-4">Choose a demo user</a></>}</p>
            )}
          </section>
        </div>

        {demoLoginEnabled && (
          <section id="demo" aria-labelledby="demo-title" className="border-y bg-background">
            <div className="mx-auto max-w-[90rem] px-5 py-8 sm:px-8">
              <h2 id="demo-title" className="font-semibold">Demo users</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Fictional people, shown during development only.</p>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {DEMO.map(([email, name, role]) => (
                  <li key={email}>
                    <form action={signInAsDemo}>
                      <input type="hidden" name="email" value={email} /><input type="hidden" name="next" value={target} />
                      <button className="flex min-h-14 w-full flex-col justify-center rounded-md border bg-card px-4 py-2 text-left text-sm hover:border-institute"><span className="font-medium">{name}</span><span className="text-muted-foreground">{role}</span></button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        <div className="overflow-hidden py-14 lg:py-20">
          <CampusSlider slides={CAMPUS} />
          <p className="mx-auto mt-14 max-w-2xl px-5 text-center font-display text-xl leading-relaxed text-balance sm:text-2xl sm:leading-relaxed">Your classes, course files and academic calendar, in one place. Marks and official attendance stay in MIS.</p>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
