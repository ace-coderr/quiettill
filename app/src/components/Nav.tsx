"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Mark } from "./Mark";
import { Wordmark } from "./Wordmark";
import { WalletButton } from "./Wallet";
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

export function Nav() {
  const path = usePathname();
  const { open: openHow } = useHow();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    setOpenKey(null);
    setMenu(false);
  }, [path]);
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
    <header className="nav">
      <div className="wrap">
        <Link href="/" className="brand" aria-label="QuietTill home">
          <Mark size={34} />
          <span className="brand-word hide-s">
            <Wordmark height={16} />
          </span>
        </Link>
        <nav className="navlinks" aria-label="Main" ref={box}>
          {GROUPS.map((g) => {
            const on = g.items.some((i) => here(path, i));
            return (
              <div className="navdrop" key={g.key}>
                <button type="button" className="navgroup" aria-expanded={openKey === g.key} aria-controls={`menu-${g.key}`} aria-current={on ? "page" : undefined} onClick={() => setOpenKey((k) => (k === g.key ? null : g.key))}>
                  {g.label} <span aria-hidden="true">▾</span>
                </button>
                {openKey === g.key && (
                  <div className="navmenu" id={`menu-${g.key}`}>
                    {g.items.map((i) => (
                      <Link key={i.href + i.label} href={i.href} aria-current={here(path, i) ? "page" : undefined}>
                        <b>{i.label}</b>
                        <small>{i.note}</small>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <Link href="/tour" aria-current={path.startsWith("/tour") ? "page" : undefined}>
            Tour
          </Link>
          <Link href="/docs" aria-current={path.startsWith("/docs") ? "page" : undefined}>
            Docs
          </Link>
        </nav>
        <div className="navright">
          <QuietRoute />
          <button className="howbtn hide-m" onClick={openHow} type="button" aria-label="How it works" title="How it works">
            ?
          </button>
          <Link href="/merchant" className="btn seal small hide-m">
            Open a till
          </Link>
          <WalletButton />
          <button className="btn ghost small menubtn" type="button" aria-expanded={menu} aria-controls="mobile-menu" onClick={() => setMenu(true)}>
            Menu
          </button>
        </div>
      </div>
      {menu && (
        <div className="mnav" id="mobile-menu" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="top">
            <Link href="/" className="brand" aria-label="QuietTill home">
              <Mark size={34} />
              <Wordmark height={16} />
            </Link>
            <button className="btn ghost small" type="button" onClick={() => setMenu(false)}>
              Close
            </button>
          </div>
          {GROUPS.map((g, gi) => (
            <section key={g.key}>
              <h3>{g.label}</h3>
              {g.items.map((i, ii) => (
                <Link key={i.href + i.label} className="big" style={{ ["--i" as string]: gi * 2 + ii } as React.CSSProperties} href={i.href} aria-current={here(path, i) ? "page" : undefined}>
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
          <Link href="/merchant" className="btn seal big block" style={{ marginTop: 18 }}>
            Open a till
          </Link>
        </div>
      )}
    </header>
  );
}
