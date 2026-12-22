import Image from "next/image";
import building from "@/assets/administrative-building.jpg";

/** The top of every dashboard: who you are, what day it is, and the one thing you most likely came to do. */
export function Welcome({ title, description, actions }: { title: string; description: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="mb-6 flex md:min-h-44 overflow-hidden rounded-lg border bg-card">
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-4 px-5 py-6 sm:px-7">
        <div>
          <h1 className="text-[1.75rem] leading-tight font-semibold sm:text-[2rem]">{title}</h1>
          <p className="mt-1.5 text-muted-foreground">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {/* The photo fills the space the words need, and never makes the header taller. */}
      <div className="relative hidden w-2/5 max-w-md md:block"><Image src={building} alt="" fill placeholder="blur" sizes="(min-width: 768px) 28rem, 1px" className="object-cover object-[45%_36%]" /></div>
    </header>
  );
}
