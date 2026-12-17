import { ACL_COLUMNS, ACL_NOTES, ACL_ROWS, HCU, LEAKS, LIMITS, PROOF_RULES, type Cell } from "@/lib/trust-data";
import { deployments as D } from "@/lib/deployments";
import { addrUrl } from "@/lib/format";
import { SOURCIFY } from "@/lib/chain";

export const metadata = { title: "How privacy works" };

function C({ v }: { v: Cell }) {
  if (v === "yes") return <span className="yes">yes</span>;
  if (v === "no") return <span className="no">no</span>;
  if (v === "pub") return <span className="pub">public</span>;
  if (v === "dash") return <span className="no">nobody</span>;
  return <span>{v}</span>;
}

const CONTRACTS: [string, string, string][] = [
  ["TillRegistry", D.registry, "Merchants, the day length and the per-payer cap"],
  ["TillRouter", D.router, "Invoices and the payment split"],
  ["TillBooks", D.books, "Locked daily totals"],
  ["TillCredit", D.credit, "Terms, advances, debt and checkpoints"],
  ["TillEscrow", D.escrow, "Pooled repayments"],
  ["ProofDesk", D.desk, "Revenue proofs: a yes or no, never a number"],
  ["cUSDCMock (token)", D.token, "The locked dollar everything is paid in"],
  ["USDCMock (test dollars)", D.usdc, "Public test token, free to mint"],
];

export default function TrustPage() {
  return (
    <div className="wrap page">
      <div className="stack" style={{ marginBottom: 26 }}>
        <span className="eyebrow">How privacy works</span>
        <h1>What is hidden, from whom, and what still shows</h1>
        <p className="lede">Amounts are locked on your own device before they reach the chain. Each locked value has a list of who may unlock it. Here is the whole list.</p>
      </div>

      <section className="stack">
        <h2>Who can unlock what</h2>
        <div className="receipt-wrap">
          <div className="receipt">
            <div className="tablewrap">
              <table className="t acl">
                <thead>
                  <tr>
                    <th>Data item</th>
                    {ACL_COLUMNS.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ACL_ROWS.map((r) => (
                    <tr key={r.item}>
                      <td>{r.item}</td>
                      {r.cells.map((c, i) => (
                        <td key={i}>
                          <C v={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <ul className="small muted">
          {ACL_NOTES.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>

      <section className="stack" style={{ marginTop: 44 }}>
        <h2>ProofDesk: the rules that stop guessing</h2>
        <p className="lede">A yes or no sounds harmless until someone asks a hundred of them. These rules are enforced by the contract, not the page.</p>
        <div className="grid3">
          {PROOF_RULES.map((l, i) => (
            <div key={l.title} className="plain line" style={{ ["--i" as string]: i }}>
              <h3>{l.title}</h3>
              <p className="muted" style={{ marginBottom: 0 }}>{l.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="stack" style={{ marginTop: 44 }}>
        <h2>What still leaks</h2>
        <p className="lede">Locked does not mean invisible. Be clear-eyed about this part.</p>
        <div className="grid3">
          {LEAKS.map((l, i) => (
            <div key={l.title} className="plain line" style={{ ["--i" as string]: i }}>
              <h3>{l.title}</h3>
              <p className="muted" style={{ marginBottom: 0 }}>{l.body}</p>
            </div>
          ))}
        </div>
        <h3 style={{ marginTop: 18 }}>Known limits of this version</h3>
        <ul className="muted">
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </section>

      <section className="stack" style={{ marginTop: 44 }}>
        <h2>The cost of keeping it private</h2>
        <p className="muted">
          Private maths costs more than normal maths. The chain limits each transaction to 20,000,000 units of it, and a chain of dependent steps to 5,000,000. Measured with the Zama test tools on the full transactions.
        </p>
        <div className="receipt-wrap">
          <div className="receipt">
            <div className="tablewrap">
              <table className="t">
                <thead>
                  <tr>
                    <th>Transaction</th>
                    <th className="num">Total</th>
                    <th className="num">Longest chain</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {HCU.map((h) => (
                    <tr key={h.tx}>
                      <td>{h.tx}</td>
                      <td className="num">{h.total}</td>
                      <td className="num">{h.depth}</td>
                      <td>{h.flag && <span className="pill warn">above 5M total</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <p className="small muted">Two paths are above 5,000,000 in total. Both stay well under the 20,000,000 transaction cap and under the 5,000,000 longest-chain cap.</p>
      </section>

      <section className="stack" style={{ marginTop: 44 }}>
        <h2>Contracts</h2>
        <p className="muted">Live on BNB Smart Chain testnet (chain id 97). Source is published and checked on Sourcify; every address links to the explorer.</p>
        <div className="plain tablewrap">
          <table className="t">
            <thead>
              <tr>
                <th>Contract</th>
                <th>Address</th>
                <th>What it does</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {CONTRACTS.map(([n, a, d]) => (
                <tr key={a}>
                  <td>{n}</td>
                  <td>
                    <a className="mono small" href={addrUrl(a)} target="_blank" rel="noreferrer">
                      {a}
                    </a>
                  </td>
                  <td className="muted">{d}</td>
                  <td>
                    <a className="small" href={`${addrUrl(a)}#code`} target="_blank" rel="noreferrer">
                      BscScan
                    </a>
                    {" · "}
                    <a className="small" href={`${SOURCIFY}/${a}`} target="_blank" rel="noreferrer">
                      Sourcify
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
