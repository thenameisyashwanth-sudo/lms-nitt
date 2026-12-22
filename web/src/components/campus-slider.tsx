"use client";
import Image, { type StaticImageData } from "next/image";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export interface Slide { src: StaticImageData; alt: string; name: string; crop?: string }

const EVERY_MS = 4500;
/** Where a slide stands, by its distance from the one in front. */
const PLACE: Record<number, string> = {
  0: "z-20 opacity-100",
  1: "z-10 translate-x-[58%] scale-[0.84] -rotate-y-[24deg] opacity-100 cursor-pointer",
  [-1]: "z-10 -translate-x-[58%] scale-[0.84] rotate-y-[24deg] opacity-100 cursor-pointer",
};

/** Campus photographs that move on by themselves. Pointing at them or tabbing to them stops them, and so does the "reduce motion" setting. To move by hand: click a side photograph, swipe, or use the arrow keys. */
export function CampusSlider({ slides }: { slides: Slide[] }) {
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const touch = useRef(0);
  const count = slides.length;
  const move = (by: number) => setIndex((i) => (i + by + count) % count);

  useEffect(() => {
    if (held || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Counting from `index` gives a full pause after someone moves the slides by hand.
    const timer = setTimeout(() => setIndex((index + 1) % count), EVERY_MS);
    return () => clearTimeout(timer);
  }, [held, index, count]);

  return (
    <section
      aria-roledescription="carousel" aria-label="Campus photographs" tabIndex={0} className="group/slider outline-none"
      onKeyDown={(e) => { if (e.key === "ArrowRight") move(1); else if (e.key === "ArrowLeft") move(-1); }}
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) setHeld(true); }} onBlur={() => setHeld(false)}
    >
      <div
        className="relative mx-auto aspect-[16/10] w-[84%] max-w-[46rem] perspective-[1600px] sm:aspect-[16/9]"
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => { const by = e.changedTouches[0].clientX - touch.current; if (Math.abs(by) > 40) move(by < 0 ? 1 : -1); }}
      >
        {slides.map((s, i) => {
          const raw = (i - index + count) % count;
          const offset = raw > count / 2 ? raw - count : raw;
          const front = offset === 0;
          return (
            <div
              key={s.name} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${count}`} aria-hidden={!front}
              onClick={Math.abs(offset) === 1 ? () => move(offset) : undefined}
              className={cn("absolute inset-0 overflow-hidden rounded-2xl shadow-photo transition-[transform,translate,scale,rotate,opacity] duration-1000 ease-[cubic-bezier(0.22,0.7,0.2,1)]", PLACE[offset] ?? "pointer-events-none z-0 scale-[0.7] opacity-0")}
            >
              <Image src={s.src} alt={s.alt} fill quality={90} placeholder="blur" sizes="(min-width: 900px) 46rem, 84vw" className={cn("object-cover", s.crop)} />
              <div aria-hidden className={cn("vignette absolute inset-0 transition-colors duration-1000", !front && "bg-black/35", front && "rounded-2xl ring-inset group-focus-visible/slider:ring-4 group-focus-visible/slider:ring-white")} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
