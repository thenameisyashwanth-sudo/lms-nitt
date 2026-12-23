"use client";
import { useState } from "react";
import { decideChange, withdrawChange } from "@/app/actions/class-changes";
import { Confirm } from "@/components/lms/confirm";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function Decide({ id, title, summary, possible }: { id: string; title: string; summary: string; possible: boolean }) {
  const [pending, run] = useAction();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  return (
    <span className="flex gap-2">
      <Confirm title="Approve this change?" body={<><p className="font-medium text-foreground">{title}</p><p>{summary}. The class and the faculty are notified now.</p></>} action="Approve change" onConfirm={() => run(() => decideChange({ id, approve: true }))} trigger={<Button size="sm" disabled={pending || !possible} aria-label={`Approve: ${title}`}>Approve</Button>} />
      <Button size="sm" variant="outline" disabled={pending} aria-label={`Decline: ${title}`} onClick={() => { setNote(""); setDeclining(true); }}>Decline</Button>
      <Dialog open={declining} onOpenChange={setDeclining}>
        <DialogContent>
          <DialogHeader><DialogTitle>Decline this request</DialogTitle><DialogDescription>{title}. {summary}.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => decideChange({ id, approve: false, note }), (r) => r.ok && setDeclining(false)); }}>
            <div className="space-y-1.5"><Label htmlFor={`note-${id}`}>Why?</Label><Textarea id={`note-${id}`} required maxLength={300} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setDeclining(false)}>Cancel</Button><Button disabled={pending}>Decline request</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </span>
  );
}

/** Faculty withdraw a waiting request. The HOD undoes an approved change. */
export function TakeBack({ id, title, undo = false }: { id: string; title: string; undo?: boolean }) {
  const [pending, run] = useAction();
  const word = undo ? "Undo" : "Withdraw";
  return <Confirm title={undo ? "Undo this change?" : "Withdraw this request?"} body={undo ? `${title}. The class goes back to its usual time, room and teacher, and everyone is told.` : `${title}. Your HOD no longer sees it.`} action={undo ? "Undo change" : "Withdraw request"} onConfirm={() => run(() => withdrawChange(id))} trigger={<Button size="sm" variant="outline" disabled={pending} aria-label={`${word}: ${title}`}>{word}</Button>} />;
}
