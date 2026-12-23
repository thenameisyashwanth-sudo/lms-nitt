import { portals } from "@/lib/integrations";
import { nowIso } from "@/lib/clock";

const NITT = "https://www.nitt.edu";
const COLUMNS: [string, [string, string][]][] = [
  ["Academics", [["Departments and centres", `${NITT}/academics/departments`], ["Academic programmes", `${NITT}/academics/programmes`], ["Rules and regulations", `${NITT}/academics/rules`], ["Faculty directory", `${NITT}/academics/faculty`]]],
  ["Services", [...(portals.mis ? [["MIS", portals.mis] as [string, string]] : []), ["Student webmail", "https://students.nitt.edu"], ["Central Library", `${NITT}/home/students/facilitiesnservices/library/`], ["Institute website", `${NITT}/`]]],
  ["Help", [["Contact", `${NITT}/contact/`], ["Right to information", `${NITT}/righttoinfoact`], ["Sitemap", `${NITT}/sitemap`]]],
];
const link = "text-white/85 underline-offset-4 hover:text-white hover:underline focus-visible:outline-white";

export function SiteFooter() {
  return (
    <footer className="bg-institute text-sm text-white">
      <div className="mx-auto grid max-w-[90rem] gap-x-10 gap-y-9 px-5 py-12 sm:grid-cols-3 sm:px-8 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <address className="leading-relaxed text-white/85 not-italic sm:col-span-3 lg:col-span-1">
          <span className="block font-display text-lg font-semibold text-white">National Institute of Technology</span>
          Tiruchirappalli 620 015, Tamil Nadu, India<br />
          <a href="tel:+914312503000" className={link}>+91 431 250 3000</a>
        </address>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h2 className="font-semibold">{title}</h2>
            <ul className="mt-2">{links.map(([label, href]) => <li key={label}><a href={href} className={`${link} inline-block py-1`}>{label}</a></li>)}</ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/20"><p className="mx-auto max-w-[90rem] px-5 py-4 text-white/85 sm:px-8">© {new Date(nowIso()).getFullYear()} National Institute of Technology, Tiruchirappalli</p></div>
    </footer>
  );
}
