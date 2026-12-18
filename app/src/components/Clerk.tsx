"use client";

import { useEffect, useRef } from "react";
import { ClerkArt, CLERK_VB } from "./ClerkArt";

export type ClerkMood = "idle" | "scan" | "fly" | "happy" | "sad" | "work";

/* One pointer listener for every Clerk that wants to look at the cursor (desktop only). Each sets --lx / --ly (-1 to 1). */
const watchers = new Set<SVGSVGElement>();
let wired = false;
function wire() {
  if (wired || typeof window === "undefined") return;
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  wired = true;
  let raf = 0;
  let px = 0;
  let py = 0;
  const run = () => {
    raf = 0;
    watchers.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const dx = (px - (r.left + r.width / 2)) / Math.max(240, r.width * 2.2);
      const dy = (py - (r.top + r.height * 0.32)) / Math.max(240, r.height * 2.2);
      el.style.setProperty("--lx", Math.max(-1, Math.min(1, dx)).toFixed(2));
      el.style.setProperty("--ly", Math.max(-1, Math.min(1, dy)).toFixed(2));
    });
  };
  window.addEventListener(
    "pointermove",
    (e) => {
      px = e.clientX;
      py = e.clientY;
      if (!raf) raf = requestAnimationFrame(run);
    },
    { passive: true },
  );
}

interface Props {
  /** Width in px (the height follows). */
  size?: number;
  /** Fill the width of the parent instead. */
  fluid?: boolean;
  mood?: ClerkMood;
  /** "head" shows only the head, for small spots. */
  crop?: "full" | "head";
  /** Eyes follow the cursor on desktop. */
  look?: boolean;
  /** Set while Clerk has just landed: plays the dust burst. */
  landed?: boolean;
  /** Kept for older call sites; the beam is now part of the scan pose. */
  beam?: boolean;
  className?: string;
}

/**
 * Clerk, the QuietTill mascot (see ClerkArt). Decorative, so hidden from assistive technology: the meaning sits in the text
 * beside it. Motion is CSS (transform and opacity only), paused while off screen, and off for reduced motion.
 */
export function Clerk({ size = 120, fluid = false, mood = "idle", crop = "full", look = false, landed = false, className = "" }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const vb = CLERK_VB[crop];
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => (e!.isIntersecting ? el.removeAttribute("data-off") : el.setAttribute("data-off", "")));
    io.observe(el);
    if (look) {
      wire();
      watchers.add(el);
    }
    return () => {
      io.disconnect();
      watchers.delete(el);
    };
  }, [look]);
  const dims = fluid ? { style: { width: "100%", height: "auto" } } : { width: size, height: Math.round((size * vb.h) / vb.w) };
  return (
    <svg ref={ref} className={`clerk ${className}`} data-mood={mood} data-crop={crop} data-land={landed ? "" : undefined} {...dims} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} aria-hidden="true" focusable="false">
      <ClerkArt />
    </svg>
  );
}
