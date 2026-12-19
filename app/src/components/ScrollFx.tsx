"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * One observer for the whole site. Elements marked data-fx, data-reveal or data-draw get data-in while they are on screen
 * and lose it when they are scrolled back below the viewport, so every animation also runs in reverse. Only transform and
 * opacity are animated (in CSS). Elements marked data-band get --p (0 to 1) as they cross the screen.
 */
export function ScrollFx() {
  const path = usePathname();
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sel = "[data-fx],[data-reveal],[data-draw],[data-wipe]";
    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) e.target.setAttribute("data-in", "");
          else if (e.boundingClientRect.top > 0) e.target.removeAttribute("data-in"); // gone below: replay when it comes back
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    );
    const scan = () => {
      document.querySelectorAll("main .page h2, main .docs h2").forEach((h) => h.setAttribute("data-wipe", ""));
      document.querySelectorAll(sel).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (reduce) el.setAttribute("data-in", "");
        else io.observe(el);
      });
    };
    scan();
    let raf = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        scan();
        watchBands();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });

    // Only bands near the screen are measured on scroll; the rest cost nothing.
    const near = new Set<HTMLElement>();
    const bandIo = new IntersectionObserver(
      (entries) => {
        for (const e of entries) (e.isIntersecting ? near.add(e.target as HTMLElement) : near.delete(e.target as HTMLElement));
        onScroll();
      },
      { rootMargin: "100px 0px" },
    );
    const watched = new WeakSet<Element>();
    const watchBands = () =>
      document.querySelectorAll<HTMLElement>("[data-band]").forEach((b) => {
        if (watched.has(b)) return;
        watched.add(b);
        bandIo.observe(b);
      });
    watchBands();
    let tick = 0;
    const onScroll = () => {
      if (tick || reduce) return;
      tick = requestAnimationFrame(() => {
        tick = 0;
        const h = window.innerHeight;
        for (const b of near) {
          const r = b.getBoundingClientRect();
          const p = Math.min(1, Math.max(0, (h - r.top) / (h + r.height)));
          b.style.setProperty("--p", p.toFixed(3));
        }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      io.disconnect();
      bandIo.disconnect();
      mo.disconnect();
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(tick);
    };
  }, [path]);
  return null;
}
