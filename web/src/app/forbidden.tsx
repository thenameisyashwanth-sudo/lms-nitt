import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function Forbidden() {
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-xl font-semibold">You do not have access to this page</h1>
      <p className="mt-2 text-muted-foreground">It belongs to another role. If you also teach or head a department, check the switch at the top of the sidebar.</p>
      <Button asChild className="mt-6"><Link href="/">Go to my dashboard</Link></Button>
    </main>
  );
}
