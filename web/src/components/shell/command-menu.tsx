"use client";
import { BookOpen, FileText, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { NavGroup } from "@/lib/nav";
import type { SearchHit } from "@/app/api/search/route";
import { ICONS } from "./icons";

const HIT_ICON = { Courses: BookOpen, Materials: FileText, People: UserRound };

export function CommandMenu({ open, onOpenChange, groups }: { open: boolean; onOpenChange: (o: boolean) => void; groups: NavGroup[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ q: string; hits: SearchHit[]; failed?: boolean }>({ q: "", hits: [] });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onOpenChange(!open); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: abort.signal });
        if (!res.ok) throw new Error();
        setResult({ q, hits: await res.json() });
      } catch { if (!abort.signal.aborted) setResult({ q, hits: [], failed: true }); }
    }, 180);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [q]);

  const go = (href: string) => { onOpenChange(false); setQuery(""); router.push(href); };
  const pages = groups.flatMap((g) => g.items).filter((i) => !i.external && i.label.toLowerCase().includes(q.toLowerCase()));
  const hits = q.length >= 2 ? result.hits : [];
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search" description="Search courses, materials and people" shouldFilter={false}>
      <CommandInput placeholder="Course, material, person or page" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{result.failed ? "Search is not available right now. Try again in a moment." : q.length >= 2 && result.q !== q ? "Searching" : "Nothing matches. Try a course code or a name."}</CommandEmpty>
        {(["Courses", "Materials", "People"] as const).map((kind) => {
          const list = hits.filter((h) => h.kind === kind);
          const Icon = HIT_ICON[kind];
          return list.length > 0 && <CommandGroup key={kind} heading={kind}>{list.map((h) => <CommandItem key={h.id} value={h.id} onSelect={() => go(h.href)}><Icon /><span className="min-w-0"><span className="block truncate">{h.title}</span><span className="block truncate text-xs text-muted-foreground">{h.detail}</span></span></CommandItem>)}</CommandGroup>;
        })}
        {pages.length > 0 && <CommandGroup heading="Pages">{pages.map((p) => { const Icon = ICONS[p.icon]; return <CommandItem key={p.href} value={p.href} onSelect={() => go(p.href)}><Icon />{p.label}</CommandItem>; })}</CommandGroup>}
      </CommandList>
    </CommandDialog>
  );
}
