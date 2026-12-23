"use client";
import { FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { uploadCalendar } from "@/app/actions/calendar-sheets";
import { useAction } from "@/components/lms/use-action";
import { cn } from "@/lib/utils";

export function UploadForm({ maxMb }: { maxMb: number }) {
  const router = useRouter();
  const [pending, run] = useAction();
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const send = (file?: File) => {
    if (!file || pending) return;
    if (!/\.pdf$/i.test(file.name)) return setError("Choose a PDF file.");
    if (file.size > maxMb * 1048576) return setError(`This file is larger than ${maxMb} MB.`);
    setError("");
    const form = new FormData();
    form.set("file", file);
    run(() => uploadCalendar(form), (r) => (r.ok ? r.href && router.push(r.href) : setError(r.error)));
  };
  return (
    <>
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files[0]); }}
        className={cn("flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-4 py-12 text-center focus-within:border-primary hover:border-primary", over && "border-primary bg-secondary", pending && "pointer-events-none opacity-60")}>
        <FileUp aria-hidden className="mb-3 size-8 text-primary" strokeWidth={1.5} />
        <span className="font-medium" aria-live="polite">{pending ? "Reading the calendar" : "Choose the PDF, or drop it here"}</span>
        <span id="file-help" className="mt-1 text-sm text-muted-foreground">Up to {maxMb} MB. Nobody else sees it until you publish.</span>
        <input type="file" accept="application/pdf,.pdf" aria-label="Calendar PDF" aria-describedby="file-help" disabled={pending} className="sr-only" onChange={(e) => { send(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </>
  );
}
