"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Clerk } from "../Clerk";
import { HeroPoster } from "./HeroPoster";

const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

class Guard extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The home hero. The settled poster paints first; the WebGL sequence loads after the page is idle, on large screens only. */
export function Hero() {
  const stage = useRef<HTMLDivElement>(null);
  const clerk = useRef<HTMLDivElement>(null);
  const [load, setLoad] = useState(false);
  const [gl, setGl] = useState(false);
  const [done, setDone] = useState(false);
  const [mood, setMood] = useState<"fly" | "scan" | "idle">("idle");
  const [landed, setLanded] = useState(false);

  useEffect(() => {
    const big = window.matchMedia("(min-width: 901px)").matches;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const save = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!big || calm || save) return;
    let cancelled = false;
    let timer = 0;
    const go = () => {
      const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      timer = window.setTimeout(() => !cancelled && (idle ? idle(() => !cancelled && setLoad(true), { timeout: 3000 }) : setLoad(true)), 1200);
    };
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("load", go);
    };
  }, []);

  const playing = gl && !done;
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="inner">
        <div className="hero-stage" ref={stage} data-gl={gl ? "1" : undefined}>
          <h1 id="hero-title" className="sr">
            QuietTill: get paid, borrow against it, show no one
          </h1>
          <HeroPoster />
          {load && stage.current && clerk.current && (
            <Guard onFail={() => setLoad(false)}>
              <HeroScene clerk={clerk.current} onReady={() => setGl(true)} onMood={setMood} onLand={() => setLanded(true)} onDone={() => setDone(true)} />
            </Guard>
          )}
          <div className="hero-clerk" ref={clerk} style={playing && !done ? { opacity: 0 } : undefined}>
            <Clerk fluid look mood={playing ? mood : "idle"} landed={landed} />
          </div>
        </div>
        <div className="hero-mobile">
          <HeroPoster tall />
          <div className="hero-mobile-clerk">
            <Clerk size={150} look />
          </div>
        </div>
        <div className="hero-copy">
          <div>
            <p className="status">
              <span className="dot-live" /> Live on BNB Smart Chain testnet · Encrypted by Zama FHE
            </p>
            <p className="lede" style={{ fontSize: "clamp(1.2rem,2.6vw,1.7rem)", color: "#fff", fontWeight: 600, lineHeight: 1.25 }}>
              Get paid. Borrow against it. <span style={{ color: "var(--seal)" }}>Show no one.</span>
            </p>
            <p className="lede">A till for merchants whose sales are nobody else&apos;s business. Customers pay with locked dollars, you borrow against your own sales, and a lender sees only whether you are on schedule.</p>
          </div>
          <div className="ctas">
            <Link prefetch={false} className="btn seal big" href="/merchant">
              Open a till
            </Link>
            <Link className="btn ghost big" href="/tour">
              Take the tour
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
