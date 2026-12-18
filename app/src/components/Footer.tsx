import Link from "next/link";
import { Wordmark } from "./Wordmark";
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
        <div className="foot-word" role="img" aria-label="QuietTill">
          <Wordmark height={100} className="fw" />
        </div>
        <div className="cols">
          <div>
            <h4>Merchant</h4>
            <ul>
              <li>
                <Link href="/merchant">Till</Link>
              </li>
              <li>
                <Link href="/merchant/books">Books</Link>
              </li>
              <li>
                <Link href="/merchant/advance">Advance</Link>
              </li>
              <li>
                <Link href="/proofs">ProofDesk</Link>
              </li>
              <li>
                <Link href="/merchant/access">Access</Link>
              </li>
            </ul>
          </div>
          <div>
            <h4>Everyone else</h4>
            <ul>
              <li>
                <Link href="/try">Customer: try it</Link>
              </li>
              <li>
                <Link href="/lender">Lender: console</Link>
              </li>
              <li>
                <Link href="/verify">Verifier: ask a till</Link>
              </li>
              <li>
                <Link href="/audit">Auditor: read books</Link>
              </li>
            </ul>
          </div>
          <div>
            <h4>Learn</h4>
            <ul>
              <li>
                <Link href="/tour">Guided tour</Link>
              </li>
              <li>
                <Link href="/trust">How privacy works</Link>
              </li>
              <li>
                <Link href="/trust#quiet-route">Quiet Route</Link>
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
        <div className="live">
          <span className="dot-live" /> Live on BNB Smart Chain testnet · Encrypted by Zama FHE
        </div>
      </div>
    </footer>
  );
}
