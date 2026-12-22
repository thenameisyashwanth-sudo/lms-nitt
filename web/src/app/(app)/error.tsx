"use client";
import { CircleAlert } from "lucide-react";
import { RetryButton } from "@/components/lms/retry-button";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-md py-20 text-center">
      <CircleAlert aria-hidden className="mx-auto mb-4 size-9 text-warning" strokeWidth={1.5} />
      <h1 className="text-xl font-semibold">This page could not load</h1>
      <p className="mt-2 text-muted-foreground">A connected system may be down. Nothing you saved is lost.</p>
      {error.digest && <p className="mt-2 text-sm text-muted-foreground">Reference for support: {error.digest}</p>}
      <RetryButton className="mt-5" onRetry={reset} />
    </div>
  );
}
