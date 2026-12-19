"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Renders its children only once it is near the viewport. The class reserves the height they will take, so nothing jumps when they arrive. */
export function InView({ children, className, margin = "500px" }: { children: ReactNode; className: string; margin?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || on) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e!.isIntersecting) {
          setOn(true);
          io.disconnect();
        }
      },
      { rootMargin: `${margin} 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [on, margin]);
  return (
    <div ref={ref} className={on ? undefined : className}>
      {on ? children : null}
    </div>
  );
}
