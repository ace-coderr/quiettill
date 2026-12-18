import Link from "next/link";
import { Mark } from "./Mark";
import { deployments as D } from "@/lib/deployments";
import { addrUrl } from "@/lib/format";
import { REPO_URL } from "@/lib/chain";

const CONTRACTS: [string, string][] = [
  ["TillRegistry", D.registry],
  ["TillRouter", D.router],
  ["TillBooks", D.books],
  ["TillCredit", D.credit],
  ["TillEscrow", D.escrow],
  ["ProofDesk", D.desk],
  ["cUSDCMock", D.token],
];

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="cols">
          <div>
            <div className="brand">
              <Mark />
              QuietTill
            </div>
            <p style={{ marginTop: 12, maxWidth: "32ch" }}>Get paid and borrow against your sales without anyone seeing your numbers.</p>
            <div className="live">
              <span className="dot-live" /> Live on BNB Smart Chain testnet
            </div>
          </div>
          <div>
            <h4>Product</h4>
            <ul>
              <li>
                <Link href="/merchant">Merchant till</Link>
              </li>
              <li>
                <Link href="/merchant/books">Private books</Link>
              </li>
              <li>
                <Link href="/merchant/advance">Advance</Link>
              </li>
              <li>
                <Link href="/lender">Lender console</Link>
              </li>
              <li>
                <Link href="/tour">Guided tour</Link>
              </li>
              <li>
                <Link href="/try">Try it yourself</Link>
              </li>
              <li>
                <Link href="/trust">How privacy works</Link>
              </li>
              <li>
                <Link href="/docs">Docs</Link>
              </li>
              <li>
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  Source code
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h4>Contracts (chain 97)</h4>
            <ul>
              {CONTRACTS.map(([n, a]) => (
                <li key={a}>
                  <a className="addr" href={addrUrl(a)} target="_blank" rel="noreferrer">
                    {n} {a.slice(0, 8)}…{a.slice(-6)}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
