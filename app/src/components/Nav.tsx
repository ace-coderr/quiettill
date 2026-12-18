"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Mark } from "./Mark";
import { WalletButton } from "./Wallet";
import { useHow } from "./HowDrawer";
import { QuietRoute } from "./QuietRoute";

const MERCHANT = [
  { href: "/merchant", label: "Till", exact: true, note: "Your tills and pay links" },
  { href: "/merchant/books", label: "Books", note: "Private daily totals" },
  { href: "/merchant/advance", label: "Advance", note: "Borrow against sales" },
  { href: "/proofs", label: "ProofDesk", note: "Answer revenue questions" },
  { href: "/merchant/access", label: "Access", note: "Let an accountant read" },
];

const LINKS = [
  { href: "/tour", label: "Tour" },
  { href: "/lender", label: "Lender" },
  { href: "/verify", label: "Verify" },
  { href: "/audit", label: "Audit" },
  { href: "/trust", label: "Privacy" },
  { href: "/docs", label: "Docs" },
];

export function Nav() {
  const path = usePathname();
  const { open } = useHow();
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLElement>(null);
  const inMerchant = MERCHANT.some((l) => (l.exact ? path === l.href : path.startsWith(l.href)));

  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  return (
    <header className="nav">
      <div className="wrap">
        <Link href="/" className="brand">
          <Mark />
          QuietTill
        </Link>
        <nav className="navlinks" aria-label="Main" ref={box}>
          <Link href="/" aria-current={path === "/" ? "page" : undefined}>
            Home
          </Link>
          <button type="button" className="navgroup" aria-expanded={menu} aria-controls="merchant-menu" aria-current={inMerchant ? "page" : undefined} onClick={() => setMenu((m) => !m)}>
            Merchant <span aria-hidden="true">▾</span>
          </button>
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={path.startsWith(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
          {menu && (
            <div className="navmenu" id="merchant-menu">
              {MERCHANT.map((l) => (
                <Link key={l.href} href={l.href} aria-current={(l.exact ? path === l.href : path.startsWith(l.href)) ? "page" : undefined}>
                  <b>{l.label}</b>
                  <small>{l.note}</small>
                </Link>
              ))}
            </div>
          )}
        </nav>
        <QuietRoute />
        <button className="btn ghost small" onClick={open} type="button">
          How it works
        </button>
        <WalletButton />
      </div>
    </header>
  );
}
