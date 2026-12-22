"use client";
import { Archive, Download, Ellipsis, Eye, EyeOff, FileText, History, Pencil, RotateCcw, Upload } from "lucide-react";
import { useState } from "react";
import { editMaterial, setMaterialStatus, uploadMaterial } from "@/app/actions/materials";
import { fieldClass } from "@/components/lms/filters";
import { EmptyState, Panel, StatusOf } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { MATERIAL_KINDS, type Material } from "@/lib/store/types";
import { ALLOWED_EXTENSIONS } from "@/lib/uploads";
import { cn } from "@/lib/utils";

export interface MaterialItem extends Material { classLabel: string; mine: boolean; versions: { version: number; fileName: string; size: number; uploadedAt: string }[] }
const size = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);

function MaterialForm({ item, offerings, maxMb, onClose }: { item?: MaterialItem; offerings?: { id: string; label: string }[]; maxMb: number; onClose: () => void }) {
  const [pending, run] = useAction();
  const [error, setError] = useState("");
  const [title, setTitle] = useState(item?.title ?? "");
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file") as File;
    if (file.size > maxMb * 1048576) return setError(`This file is larger than ${maxMb} MB. Compress it or split it.`);
    setError("");
    run(() => (item ? editMaterial(item.id, form) : uploadMaterial(form)), (r) => (r.ok ? onClose() : setError(r.error)));
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {offerings && <div className="space-y-1.5"><Label htmlFor="offeringId">Course and class</Label><select id="offeringId" name="offeringId" required defaultValue="" className={cn(fieldClass, "w-full")}><option value="" disabled>Choose a course</option>{offerings.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></div>}
      <div className="space-y-1.5"><Label htmlFor="file">{item ? "Replace the file (optional)" : "File"}</Label><Input id="file" name="file" type="file" required={!item} accept={ALLOWED_EXTENSIONS.map((x) => `.${x}`).join(",")} aria-describedby="file-help" onChange={(e) => { const f = e.target.files?.[0]; if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")); }} /><p id="file-help" className="text-xs text-muted-foreground">Up to {maxMb} MB. PDF, slides, documents, images or ZIP.{item && " The old file stays in the version history."}</p></div>
      <div className="space-y-1.5"><Label htmlFor="title">Title</Label><Input id="title" name="title" required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5"><Label htmlFor="kind">Type</Label><select id="kind" name="kind" defaultValue={item?.kind ?? "Notes"} className={cn(fieldClass, "w-full")}>{MATERIAL_KINDS.map((k) => <option key={k}>{k}</option>)}</select></div>
        <div className="space-y-1.5"><Label htmlFor="unit">Unit (optional)</Label><Input id="unit" name="unit" type="number" min={1} max={12} defaultValue={item?.unit ?? ""} /></div>
      </div>
      <div className="space-y-1.5"><Label htmlFor="description">Description (optional)</Label><Textarea id="description" name="description" rows={2} maxLength={1000} defaultValue={item?.description} /></div>
      {!item && <label className="flex min-h-9 items-center gap-2.5 text-sm"><input type="checkbox" name="publish" defaultChecked className="size-4 accent-[var(--primary)]" /> Publish now and notify the class</label>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button disabled={pending}>{pending ? "Uploading" : item ? "Save changes" : "Upload material"}</Button></DialogFooter>
    </form>
  );
}

export function UploadButton({ offerings, maxMb }: { offerings: { id: string; label: string }[]; maxMb: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!offerings.length}><Upload /> Upload material</Button>
      <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[92dvh] overflow-y-auto"><DialogHeader><DialogTitle>Upload material</DialogTitle><DialogDescription>Only the class you choose can see it.</DialogDescription></DialogHeader><MaterialForm offerings={offerings} maxMb={maxMb} onClose={() => setOpen(false)} /></DialogContent></Dialog>
    </>
  );
}

export function MaterialList({ items, manage, filtered, maxMb }: { items: MaterialItem[]; manage: boolean; filtered: boolean; maxMb: number }) {
  const [editing, setEditing] = useState<MaterialItem | null>(null);
  const [history, setHistory] = useState<MaterialItem | null>(null);
  const [pending, run] = useAction();
  if (!items.length) return <Panel><EmptyState title={filtered ? "No materials match" : "No materials yet"} body={filtered ? "Clear a filter or try another word." : manage ? "Upload your first notes or slides." : "Your faculty have not shared anything yet. You get a notification when they do."} /></Panel>;
  return (
    <Panel flush>
      <ul className="divide-y">
        {items.map((m) => {
          const latest = m.versions[0];
          return (
            <li key={m.id} className="flex items-start gap-3.5 px-4 py-3.5 sm:px-5">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-sidebar-active text-sidebar-active-foreground max-sm:hidden"><FileText className="size-5" /></span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium">{m.title}</span>{manage && <StatusOf value={m.status} />}</p>
                <p className="text-muted-foreground">{m.courseCode} {m.courseName}, {m.kind.toLowerCase()}{m.unit && `, unit ${m.unit}`}</p>
                {m.description && <p className="mt-1">{m.description}</p>}
                <p className="mt-1 text-xs text-muted-foreground">{manage ? m.classLabel : m.ownerName}, {fmtDate(m.updatedAt)}{latest && `, ${latest.fileName.split(".").pop()?.toUpperCase()} ${size(latest.size)}`}{m.versions.length > 1 && <>, <button type="button" className="underline underline-offset-2" onClick={() => setHistory(m)}>version {latest.version}</button></>}</p>
              </div>
              <Button asChild variant="outline" size="sm"><a href={`/api/materials/${m.id}`} aria-label={`Download ${m.title}`}><Download /><span className="max-sm:hidden">Download</span></a></Button>
              {manage && m.mine && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" disabled={pending} aria-label={`More actions for ${m.title}`}><Ellipsis /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing(m)}><Pencil /> Edit or replace file</DropdownMenuItem>
                    {m.status === "Draft" && <DropdownMenuItem onSelect={() => run(() => setMaterialStatus(m.id, "Published"))}><Eye /> Publish</DropdownMenuItem>}
                    {m.status === "Published" && <DropdownMenuItem onSelect={() => run(() => setMaterialStatus(m.id, "Draft"))}><EyeOff /> Unpublish</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => setHistory(m)}><History /> Version history</DropdownMenuItem>
                    {m.status === "Archived" ? <DropdownMenuItem onSelect={() => run(() => setMaterialStatus(m.id, "Draft"))}><RotateCcw /> Restore as draft</DropdownMenuItem> : <DropdownMenuItem onSelect={() => run(() => setMaterialStatus(m.id, "Archived"))}><Archive /> Archive</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          );
        })}
      </ul>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}><DialogContent className="max-h-[92dvh] overflow-y-auto"><DialogHeader><DialogTitle>Edit material</DialogTitle><DialogDescription>{editing?.courseCode} {editing?.courseName}</DialogDescription></DialogHeader>{editing && <MaterialForm item={editing} maxMb={maxMb} onClose={() => setEditing(null)} />}</DialogContent></Dialog>
      <Dialog open={!!history} onOpenChange={(o) => !o && setHistory(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Version history</DialogTitle><DialogDescription>{history?.title}</DialogDescription></DialogHeader>
          <ul className="divide-y text-sm">{history?.versions.map((x) => <li key={x.version} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0"><span className="font-medium">Version {x.version}</span><span className="block truncate text-muted-foreground">{x.fileName}, {size(x.size)}, {fmtDateTime(x.uploadedAt)}</span></span><Button asChild size="sm" variant="outline"><a href={`/api/materials/${history.id}?v=${x.version}`} aria-label={`Download version ${x.version}`}><Download /></a></Button></li>)}</ul>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
