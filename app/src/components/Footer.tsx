import Link from "next/link";
import { Mark } from "./Mark";
import { FooterPeek } from "./FooterPeek";
import { REPO_URL } from "@/lib/consts";

const COLS: { h: string; links: [string, string][] }[] = [
  { h: "Merchant", links: [["Till", "/merchant"], ["Books", "/merchant/books"], ["Advance", "/merchant/advance"], ["ProofDesk", "/proofs"], ["Access", "/merchant/access"]] },
  { h: "Customer", links: [["Try it", "/try"], ["Quiet Route", "/trust#quiet-route"]] },
  { h: "Lender", links: [["Console", "/lender"], ["How privacy works", "/trust"]] },
  { h: "Verifier", links: [["Ask a till", "/verify"], ["ProofDesk explained", "/proofs"]] },
  { h: "Auditor", links: [["Read granted books", "/audit"], ["How access works", "/merchant/access"]] },
];

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="foot-top">
          <p className="foot-line">Your sales are your business.</p>
          <div className="foot-cta">
            <Link prefetch={false} className="btn seal big" href="/merchant">
              Open a till
            </Link>
            <Link className="btn ghost big" href="/tour">
              Take the tour
            </Link>
          </div>
        </div>
        <hr className="foot-rule" />
        <div className="foot-main">
          <div className="foot-brand">
            <Mark size={64} />
            <div className="foot-word" role="img" aria-label="QuietTill">
              <span aria-hidden="true">QUIET</span>
              <span aria-hidden="true">TILL</span>
            </div>
          </div>
          <div className="foot-links">
            <nav className="foot-cols" aria-label="Footer">
              {COLS.map((c) => (
                <div key={c.h}>
                  <h4>{c.h}</h4>
                  <ul>
                    {c.links.map(([t, h]) => (
                      <li key={t}>
                        <Link prefetch={false} href={h}>{t}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <div>
                <h4>Resources</h4>
                <ul>
                  <li>
                    <Link href="/tour">Tour</Link>
                  </li>
                  <li>
                    <Link href="/docs">Docs</Link>
                  </li>
                  <li>
                    <Link href="/trust">Trust</Link>
                  </li>
                  <li>
                    <a href={REPO_URL} target="_blank" rel="noreferrer">
                      GitHub
                    </a>
                  </li>
                  <li>
                    <Link href="/trust#contracts">Contract addresses</Link>
                  </li>
                </ul>
              </div>
            </nav>
            <p className="live">
              <span className="dot-live" /> Live on BNB Smart Chain testnet · Encrypted by Zama FHE · Private by Quiet Route
            </p>
          </div>
        </div>
      </div>
      <FooterPeek />
    </footer>
  );
}
