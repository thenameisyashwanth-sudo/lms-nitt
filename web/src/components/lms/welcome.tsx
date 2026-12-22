import Link from "next/link";
import { PersonPhoto } from "./person-photo";

/** The top of every dashboard: who you are, what day it is, and the one thing you most likely came to do. */
export function Welcome({ title, description, actions, name, photo }: { title: string; description: React.ReactNode; actions?: React.ReactNode; name: string; photo: string | null }) {
  return (
    <header className="mb-6 flex items-center justify-between gap-5 rounded-xl border bg-card shadow-panel px-5 py-6 sm:px-7">
      <div className="min-w-0">
        <h1 className="text-[1.75rem] leading-tight font-semibold sm:text-[2rem]">{title}</h1>
        <p className="mt-1.5 text-muted-foreground">{description}</p>
        {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
      </div>
      <Link href="/profile" className="shrink-0 rounded-xl text-center text-sm text-muted-foreground underline-offset-4 hover:underline">
        <PersonPhoto name={name} url={photo} className="mx-auto size-18 text-2xl sm:size-28 sm:text-4xl" />
        {photo ? <span className="sr-only">My profile</span> : <span className="mt-2 block">Add photo</span>}
      </Link>
    </header>
  );
}
