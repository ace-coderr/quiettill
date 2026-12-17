"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mark } from "./Mark";
import { WalletButton } from "./Wallet";
import { useHow } from "./HowDrawer";

const LINKS = [
  { href: "/", label: "Home", exact: true },
  { href: "/merchant", label: "Till", exact: true },
  { href: "/merchant/books", label: "Books" },
  { href: "/merchant/advance", label: "Advance" },
  { href: "/lender", label: "Lender" },
  { href: "/trust", label: "Privacy" },
];

export function Nav() {
  const path = usePathname();
  const { open } = useHow();
  return (
    <header className="nav">
      <div className="wrap">
        <Link href="/" className="brand">
          <Mark />
          QuietTill
        </Link>
        <nav className="navlinks" aria-label="Main">
          {LINKS.map((l) => {
            const active = l.exact ? path === l.href : path.startsWith(l.href);
            return (
              <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}>
                {l.label}
              </Link>
            );
          })}
        </nav>
        <button className="btn ghost small" onClick={open} type="button">
          How it works
        </button>
        <WalletButton />
      </div>
    </header>
  );
}
