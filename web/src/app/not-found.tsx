import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-xl font-semibold">We could not find that page</h1>
      <p className="mt-2 text-muted-foreground">The link may be old, or the item may have been removed.</p>
      <Button asChild className="mt-6"><Link href="/">Go to my dashboard</Link></Button>
    </main>
  );
}
