import Image from "next/image";
import { cn } from "@/lib/utils";

/** The emblem file comes from the institute's website. Replace public/brand/nitt-logo.png to update it everywhere. */
export const BrandMark = ({ className }: { className?: string }) => <Image src="/brand/nitt-logo.png" alt="" width={176} height={176} unoptimized className={cn("size-10 shrink-0 object-contain", className)} />;

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-3", className)}>
      <BrandMark className="rounded-full bg-white p-px ring-2 ring-white" />
      <span className="min-w-0 leading-tight">
        <span className="block truncate font-display text-lg leading-tight font-bold">NIT Tiruchirappalli</span>
        <span className="block truncate text-xs opacity-90">Learning Management System</span>
      </span>
    </span>
  );
}
