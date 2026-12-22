import { notFound } from "next/navigation";
import { integrationModes } from "@/lib/integrations";
import { requireViewer } from "@/lib/session";

/** Stands in for the PhD team's page while PHD_MODE=mock. It shows where their screens will load. */
export default async function PhdDemo() {
  await requireViewer();
  if (integrationModes.phd !== "mock") notFound();
  return (
    <main className="min-h-dvh bg-white p-6 text-[#1c1a19] sm:p-10">
      <h1 className="text-xl font-semibold">The PhD system loads here</h1>
      <p className="mt-2 max-w-prose text-[#5f5a57]">The PhD team owns every screen in this frame. They supply its address through the PhD adapter, and scholars arrive already signed in.</p>
      <h2 className="mt-8 font-semibold">Screens they plan to provide</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5"><li>Research progress and milestones</li><li>Doctoral committee meetings</li><li>Comprehensive exam and synopsis</li><li>Thesis submission and viva</li></ul>
    </main>
  );
}
