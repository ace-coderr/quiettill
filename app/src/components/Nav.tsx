"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Mark } from "./Mark";
import { NavWallet } from "./NavWallet";
import { useHow } from "./HowDrawer";
import { QuietRoute } from "./QuietRoute";

interface Item {
  href: string;
  label: string;
  note: string;
  exact?: boolean;
}
interface Group {
  key: string;
  label: string;
  items: Item[];
}

/** One group per role. Everything here is a real page. */
const GROUPS: Group[] = [
  {
    key: "merchant",
    label: "Merchant",
    items: [
      { href: "/merchant", label: "Till", exact: true, note: "Your tills and pay links" },
      { href: "/merchant/books", label: "Books", note: "Private daily totals" },
      { href: "/merchant/advance", label: "Advance", note: "Borrow against sales" },
      { href: "/proofs", label: "ProofDesk", note: "Answer revenue questions" },
      { href: "/merchant/access", label: "Access", note: "Let an accountant read" },
    ],
  },
  {
    key: "customer",
    label: "Customer",
    items: [
      { href: "/try", label: "Try it", note: "Pay a locked invoice in five minutes" },
      { href: "/trust", label: "What payers see", note: "Who can read a payment" },
    ],
  },
  {
    key: "lender",
    label: "Lender",
    items: [
      { href: "/lender", label: "Console", note: "Fund the pool, set the terms" },
      { href: "/docs", label: "How lending works", note: "Terms, checks and defaults" },
    ],
  },
  {
    key: "verifier",
    label: "Verifier",
    items: [
      { href: "/verify", label: "Ask a till", note: "One revenue question, a yes or no back" },
      { href: "/docs", label: "ProofDesk explained", note: "What a proof does and does not show" },
    ],
  },
  {
    key: "auditor",
    label: "Auditor",
    items: [
      { href: "/audit", label: "Read granted books", note: "Time-boxed and read only" },
      { href: "/trust", label: "How access works", note: "What an auditor can unlock" },
    ],
  },
];

const here = (path: string, i: Item) => (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/"));

/** The bar: plain links, two with drop-down panels. Every entry is a real page. */
type Entry = { label: string; href?: string; items?: Item[]; match?: string[] };
const VERIFY: Item[] = [
  { href: "/verify", label: "Verifier: ask a till", note: "One revenue question, a yes or no back" },
  { href: "/audit", label: "Auditor: read books", note: "Time-boxed and read only" },
  { href: "/trust", label: "Who can read what", note: "What payers, lenders and auditors see" },
];
const BAR: Entry[] = [
  { label: "Merchant", items: GROUPS[0]!.items },
  { label: "Customer", href: "/try", match: ["/try", "/pay"] },
  { label: "Lender", href: "/lender" },
  { label: "Verify", items: VERIFY },
  { label: "Tour", href: "/tour" },
  { label: "Docs", href: "/docs" },
];
const entryOn = (path: string, e: Entry) => (e.items ? e.items.some((i) => here(path, i)) : (e.match ?? [e.href!]).some((m) => path === m || path.startsWith(m + "/")));

export function Nav() {
  const path = usePathname();
  const { open: openHow } = useHow();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    setOpenKey(null);
    setMenu(false);
  }, [path]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    if (!openKey) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpenKey(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpenKey(null);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [openKey]);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
    };
  }, [menu]);

  return (
    <header className={`nav${scrolled ? " scrolled" : ""}`}>
      <div className="navbar">
        <Link href="/" className="brand" aria-label="QuietTill home">
          <Mark size={32} />
          <span className="brand-word">quiettill</span>
        </Link>
        <nav className="navlinks" aria-label="Main" ref={box}>
          {BAR.map((e) => {
            const on = entryOn(path, e);
            if (!e.items) {
              return (
                <Link prefetch={false} key={e.label} href={e.href!} className="navlink" aria-current={on ? "page" : undefined}>
                  {e.label}
                </Link>
              );
            }
            return (
              <div className="navdrop" key={e.label}>
                <button type="button" className="navlink" aria-expanded={openKey === e.label} aria-controls={`menu-${e.label}`} aria-current={on ? "page" : undefined} onClick={() => setOpenKey((k) => (k === e.label ? null : e.label))}>
                  {e.label} <span className="caret" aria-hidden="true" />
                </button>
                {openKey === e.label && (
                  <div className="navmenu" id={`menu-${e.label}`}>
                    {e.items.map((i) => (
                      <Link prefetch={false} key={i.href + i.label} href={i.href} aria-current={here(path, i) ? "page" : undefined}>
                        <b>{i.label}</b>
                        <small>{i.note}</small>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="navright">
          <span className="hide-m">
            <QuietRoute />
          </span>
          <span className="hide-m">
            <NavWallet />
          </span>
          <Link prefetch={false} href="/merchant" className="navcta hide-m">
            Open a till
          </Link>
          <button className="menubtn" type="button" aria-expanded={menu} aria-controls="mobile-menu" onClick={() => setMenu(true)}>
            Menu
          </button>
        </div>
      </div>
      {menu && (
        <div className="mnav" id="mobile-menu" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="top">
            <Link href="/" className="brand" aria-label="QuietTill home">
              <Mark size={32} />
              <span className="brand-word">quiettill</span>
            </Link>
            <button className="menubtn show" type="button" onClick={() => setMenu(false)}>
              Close
            </button>
          </div>
          {GROUPS.map((g, gi) => (
            <section key={g.key}>
              <h3>{g.label}</h3>
              {g.items.map((i, ii) => (
                <Link prefetch={false} key={i.href + i.label} className="big" style={{ ["--i" as string]: gi * 2 + ii } as React.CSSProperties} href={i.href} aria-current={here(path, i) ? "page" : undefined}>
                  {i.label}
                  <small>{i.note}</small>
                </Link>
              ))}
            </section>
          ))}
          <section>
            <h3>Learn</h3>
            <Link className="big" style={{ ["--i" as string]: 12 } as React.CSSProperties} href="/tour">
              Tour
              <small>See who can read what</small>
            </Link>
            <Link className="big" style={{ ["--i" as string]: 13 } as React.CSSProperties} href="/docs">
              Docs
              <small>QuietTill in plain words</small>
            </Link>
            <button
              type="button"
              className="big linkish"
              style={{ ["--i" as string]: 14 } as React.CSSProperties}
              onClick={() => {
                setMenu(false);
                openHow();
              }}
            >
              How it works
              <small>The short version</small>
            </button>
          </section>
          <section className="mtools">
            <QuietRoute />
            <NavWallet menu />
          </section>
          <Link prefetch={false} href="/merchant" className="navcta full">
            Open a till
          </Link>
        </div>
      )}
    </header>
  );
}
