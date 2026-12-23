"use client";
import { useRef } from "react";
import { toast } from "sonner";
import { removePhoto, savePhoto } from "@/app/actions/photo";
import { PersonPhoto } from "@/components/lms/person-photo";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";

const SIZE = 480;

/** Crops to a square, a little above the middle where faces are, and shrinks it before it leaves the device. */
async function square(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const draw = canvas.getContext("2d")!;
  draw.fillStyle = "#fff";
  draw.fillRect(0, 0, SIZE, SIZE);
  draw.drawImage(image, (image.width - side) / 2, (image.height - side) * 0.3, side, side, 0, 0, SIZE, SIZE);
  return new Promise((done, failed) => canvas.toBlob((b) => (b ? done(b) : failed(new Error("empty"))), "image/jpeg", 0.88));
}

export function PhotoForm({ name, url, own }: { name: string; url: string | null; own: boolean }) {
  const [pending, run] = useAction();
  const input = useRef<HTMLInputElement>(null);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    let photo: Blob;
    try { photo = await square(file); } catch { toast.error("This file cannot be opened as a photo. Choose a JPG or PNG."); return; } finally { if (input.current) input.current.value = ""; }
    const form = new FormData();
    form.set("photo", photo, "photo.jpg");
    run(() => savePhoto(form));
  };
  return (
    <div className="flex flex-wrap items-center gap-5">
      <PersonPhoto name={name} url={url} className="size-24 text-3xl" />
      <div>
        <p className="text-sm text-muted-foreground">Only you see this photo in the LMS.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Your photo" tabIndex={-1} className="sr-only" onChange={(e) => void choose(e.target.files?.[0])} />
          <Button type="button" disabled={pending} onClick={() => input.current?.click()}>{own ? "Change photo" : "Add photo"}</Button>
          {own && <Button type="button" variant="outline" disabled={pending} onClick={() => run(removePhoto)}>Remove</Button>}
        </div>
      </div>
    </div>
  );
}
