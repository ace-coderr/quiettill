import Link from "next/link";
import { PageFor, PageHead } from "@/components/ui";
import { deployments as D } from "@/lib/deployments";
import { addrUrl, txUrl } from "@/lib/format";
import { REPO_URL, SOURCIFY } from "@/lib/consts";
import { HCU } from "@/lib/trust-data";
import { BNB_STACK } from "@/lib/bnb-stack";

export const metadata = { title: "Docs" };

const CONTRACTS: [string, string, string][] = [
  ["TillRegistry", D.registry, "Merchants, payout addresses"],
  ["TillRouter", D.router, "Invoices and the payment split"],
  ["TillBooks", D.books, "Locked daily totals"],
  ["TillCredit", D.credit, "Terms, advances, debt, checkpoints"],
  ["TillEscrow", D.escrow, "Pooled repayments"],
  ["ProofDesk", D.desk, "Yes or no revenue proofs"],
  ["cUSDCMock", D.token, "The locked dollar"],
  ["USDCMock", D.usdc, "Free test dollars"],
];

const FLOW: { who: string; what: string }[] = [
  { who: "Merchant", what: "Types an amount and the customer's wallet. The browser locks the amount before it is sent, so the chain only ever holds an unreadable value. An invoice can be left open to anyone, but then someone determined could work out the amount by paying it in rising amounts." },
  { who: "Customer", what: "Pays in locked dollars. The contract checks the amount against the locked invoice without opening either, and refunds an underpayment in the same transaction." },
  { who: "Books", what: "Adds each payment to a locked daily total. Only the merchant (and anyone the merchant lets in for a few days) can unlock it." },
  { who: "Lender", what: "Sets terms in the open. A merchant's limit is computed from the locked totals and only the merchant can read it. The advance is paid out in locked dollars." },
  { who: "Repayment", what: "A share of every sale goes toward the advance, computed in locked form. At each progress check the chain publishes one yes or no: behind or not, repaid or not." },
  { who: "Verifier", what: "A landlord or supplier asks one question from a fixed ladder. The merchant approves and a single yes or no comes back, readable only by the asker." },
];

export default function DocsPage() {
  return (
    <div className="wrap page docs">
      <PageHead eyebrow="Docs" title="QuietTill in plain words" lede={<>A till where a business gets paid, borrows against its sales and proves it is doing well, while the public chain sees only locked numbers.</>}>The short version of how QuietTill works, who can read what, how to run it and what changes before real money. The repository README has the long version.</PageHead>

      <section className="stack">
        <h2>The 30 second version</h2>
        <ul>
          <li>Built on Zama&apos;s confidential computing for the EVM, live on BNB Smart Chain testnet.</li>
          <li>Invoices, payments, daily sales, debt and credit limits are all <b>encrypted on the chain</b>. The contracts compute on them without opening them.</li>
          <li>A lender can rely on a merchant by reading only <b>one public yes or no</b> at each progress check, never the books.</li>
          <li>An accountant can be let in for a few days, and a landlord can ask a revenue question and get a yes or no.</li>
          <li>Nothing here is mocked: every number you can unlock comes from a real transaction.</li>
        </ul>
        <p>
          <Link className="btn seal" href="/tour">Take the tour</Link> <Link className="btn ghost" href="/try">Try it yourself</Link>
        </p>
      </section>

      <section className="stack" style={{ marginTop: 40 }}>
        <h2>The problem</h2>
        <p>
          A small business that takes card-style payments on a public chain shows every sale to its competitors, its landlord and its lender. Lenders normally fix this by asking for statements, which is slow and
          leaky. QuietTill keeps the numbers locked and still lets a lender, an accountant or a landlord get exactly the answer they need.
        </p>
      </section>

      <section className="stack" style={{ marginTop: 40 }}>
        <h2>How it works</h2>
        <ol className="flow">
          {FLOW.map((f) => (
            <li key={f.who}>
              <b>{f.who}</b>
              <span>{f.what}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="stack" style={{ marginTop: 40 }}>
        <h2>Who can read what</h2>
        <p>
          The full table, what still leaks, who holds admin powers and what we found when we attacked it are on the <Link href="/trust">privacy page</Link>. In short: the merchant reads everything about its own till, the payer reads the invoice it pays, the lender
          reads only the advance it paid out and the settlements it receives, a verifier reads only its own yes or no, an auditor reads what the merchant granted until the grant ends, and everyone else sees locked strips. One step is public: locking test dollars shows its amount, so the app locks round amounts, and locking well before you pay hides more.
        </p>
      </section>

      <section className="stack" style={{ marginTop: 40 }}>
        <h2>What it costs the chain</h2>
        <p className="muted">Private maths is measured in units. The limits are 20,000,000 per transaction and 5,000,000 for the longest chain of steps.</p>
        <div className="plain tablewrap">
          <table className="t">
            <thead>
              <tr>
                <th>Transaction</th>
                <th className="num">Total</th>
                <th className="num">Longest chain</th>
              </tr>
            </thead>
            <tbody>
              {HCU.map((h) => (
                <tr key={h.tx}>
                  <td>{h.tx}</td>
                  <td className="num">{h.total}</td>
                  <td className="num">{h.depth}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="stack" style={{ marginTop: 40 }}>
        <h2>Use it from an AI agent</h2>
        <p>
          A small MCP server in the repository lets an agent read a till, create a pay link or ask for a revenue proof. It holds no keys of its own: you give it a wallet key in its environment, it only reads what that wallet is entitled to, caps what it will write, and has a read-only mode.
        </p>
        <pre className="code">{`cd mcp && npm install && npm run build
QUIETTILL_READ_ONLY=1 QUIETTILL_PRIVATE_KEY=<your test key> node dist/index.js`}</pre>
        <p>
          An agent that asks for proofs or reads books can give itself an on-chain identity (ERC-8004). <code>register_agent_identity</code> shows the cost first and sends only after you confirm; it refuses a wallet that belongs to a till. <code>get_agent_identity</code> looks one up. The key is read from the server&apos;s own environment and is never passed to a tool.
        </p>
        <p className="small muted">Set QUIET_ROUTE=1 to send every network call of the server (RPC reads, transaction broadcast, relayer) through the Nym mixnet. It refuses to send anything until the mixnet is up. The tool quiet_route_status shows where traffic went. If the exit goes silent, calls say to restart the server.</p>
        <p className="small muted">
          Through the mixnet, payments and pay links are slow: their proof is about 38 KB, and the mixnet client stalls on uploads over about 11 KB (<a className="link" href="https://github.com/nymtech/nym/issues/7569" target="_blank" rel="noreferrer">nymtech/nym#7569</a>). Allow a few minutes.
        </p>
      </section>

      <section className="stack" style={{ marginTop: 40 }}>
        <h2>Live contracts</h2>
        <p className="muted">BNB Smart Chain testnet, chain id 97. Source is verified on Sourcify and BscScan.</p>
        <div className="plain tablewrap">
          <table className="t">
            <tbody>
              {CONTRACTS.map(([n, a, d]) => (
                <tr key={a}>
                  <td><b>{n}</b></td>
                  <td>
                    <a className="mono small" href={addrUrl(a)} target="_blank" rel="noreferrer">{a}</a>
                  </td>
                  <td className="muted">{d}</td>
                  <td>
                    <a className="small" href={`${SOURCIFY}/${a}`} target="_blank" rel="noreferrer">Sourcify</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">
          Source code: <a href={REPO_URL} target="_blank" rel="noreferrer">{REPO_URL.replace("https://", "")}</a>
        </p>
      </section>

      <section className="stack" id="bnb" style={{ marginTop: 40 }}>
        <h2>Built on the BNB stack</h2>
        {BNB_STACK.map((b) => (
          <div key={b.what} className="plain">
            <h3>{b.what}</h3>
            <p className="muted" style={{ marginBottom: b.links.length ? 8 : 0 }}>{b.use}</p>
            {b.links.length > 0 && (
              <p className="small" style={{ marginBottom: 0 }}>
                {b.links.map((l, i) => (
                  <span key={l.label}>
                    {i > 0 && " · "}
                    <a href={l.tx ? txUrl(l.tx) : addrUrl(l.address!)} target="_blank" rel="noreferrer">
                      {l.label}
                    </a>
                  </span>
                ))}
              </p>
            )}
          </div>
        ))}
      </section>

      <section className="stack" style={{ marginTop: 40 }}>
        <h2>Before real money</h2>
        <p>
          The contracts contain no testnet addresses: they pick Zama&apos;s addresses from the chain id and already support BNB Smart Chain mainnet. A single deploy script reads everything else from a config file. One thing would have to change first if the mainnet token uses the newer transfer callback of OpenZeppelin&apos;s confidential contracts, which no longer refunds by itself: the script checks and stops. Admin keys move to a multisig with a timelock, and an outside audit comes first. The{" "}
          <Link href="/trust#admin">privacy page</Link> lists every admin power and the emergency stop, step by step.
        </p>
      </section>
    </div>
  );
}
