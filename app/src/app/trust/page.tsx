import { PageFor, PageHead } from "@/components/ui";
import { ACL_COLUMNS, ACL_NOTES, ACL_ROWS, ADMIN, FINDINGS, HCU, INFERENCE, LEAKS, LIMITS, MAINNET, PROOF_RULES, ROUTE_FLOWS, RUNBOOK, type Cell } from "@/lib/trust-data";
import { IDENTITY_CAVEAT, IDENTITY_REGISTRY } from "@/lib/agent-identity";
import routeReport from "@/lib/route-report.json";
import { deployments as D } from "@/lib/deployments";
import { addrUrl } from "@/lib/format";
import { SOURCIFY } from "@/lib/consts";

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

const sec = (ms: number | null) => (ms === null ? "n/a" : `${(ms / 1000).toFixed(1)} s`);

function QuietRouteSection() {
  return (
    <section className="stack" id="quiet-route" style={{ marginTop: 44 }}>
      <h2>Quiet Route: hiding your network address</h2>
      <p className="lede">
        On a public chain the servers you talk to see your internet address next to your wallet address. Quiet Route sends the web app&apos;s reads and unlocks, and everything the MCP server does, through the Nym mixnet, so those servers see a mixnet exit instead of you. It is a switch in the top bar and it is off until you turn it on.
      </p>
      <div className="receipt-wrap">
        <div className="receipt">
          <div className="tablewrap">
            <table className="t">
              <thead>
                <tr>
                  <th>Flow</th>
                  <th>Goes to</th>
                  <th>Route</th>
                  <th>Why, if not the mixnet</th>
                </tr>
              </thead>
              <tbody>
                {ROUTE_FLOWS.map((f) => (
                  <tr key={f.flow}>
                    <td>{f.flow}</td>
                    <td className="small">{f.to}</td>
                    <td>{f.route === "mixnet" ? <span className="yes">mixnet</span> : <span className="no">clearnet</span>}</td>
                    <td className="small">{f.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <h3>Measured on BNB Smart Chain testnet</h3>
      <p className="small muted">
        Run on {routeReport.generatedAt.slice(0, 10)}; tunnel setup took {sec(routeReport.tunnelSetupMs)}. Bypass check: <b>{routeReport.bypassCheck}</b>. {routeReport.ipMasking}
      </p>
      <div className="receipt-wrap">
        <div className="receipt">
          <div className="tablewrap">
            <table className="t">
              <thead>
                <tr>
                  <th>Flow</th>
                  <th>Address the echo service saw (mixnet / direct)</th>
                  <th>Mixnet p50 / p95</th>
                  <th>Direct p50 / p95</th>
                  <th>Success (mixnet / direct)</th>
                  <th>Requests routed / key GETs direct / bypassed</th>
                </tr>
              </thead>
              <tbody>
                {routeReport.flows.map((f) => (
                  <tr key={f.key}>
                    <td>{f.title}</td>
                    <td className="small">
                      {f.mixnet.endpointSawIp} / {f.direct.endpointSawIp}
                    </td>
                    <td>
                      {sec(f.mixnet.p50Ms)} / {sec(f.mixnet.p95Ms)}
                    </td>
                    <td>
                      {sec(f.direct.p50Ms)} / {sec(f.direct.p95Ms)}
                    </td>
                    <td>
                      {f.mixnet.ok}/{f.mixnet.runs} / {f.direct.ok}/{f.direct.runs}
                    </td>
                    <td>
                      {f.mixnet.routed} / {f.mixnet.exception} / {f.mixnet.bypass}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <ul className="small muted">
        <li>It is slower: a few seconds per request and 10 to 60 seconds to connect the first time. Latency is the price of not being traceable.</li>
        <li>
          Payments and pay links are slower still: their proof is about 38 KB, and the mixnet client stalls on uploads over about 11 KB (<a className="link" href="https://github.com/nymtech/nym/issues/7569" target="_blank" rel="noreferrer">nymtech/nym#7569</a>). The page allows 3 minutes for that upload.
        </li>
        <li>
          Some mixnet exits forward nothing (<a className="link" href="https://github.com/nymtech/nym/issues/7548" target="_blank" rel="noreferrer">nymtech/nym#7548</a>). The page notices and loads again with another one, 3 tries at most, but never once you have started something. If an exit goes silent later, it offers to switch.
        </li>
        <li>If the mixnet cannot be reached, nothing is sent. The page asks you to try again or to turn Quiet Route off. It never quietly goes direct.</li>
        <li>The check that catches a bypass: the browser blocks every other host while Quiet Route is on (a page policy), a guard counts any request it cannot divert, and the report and the MCP server watch every new network connection of the process.</li>
        <li>
          The full report is in the repository: <code>reports/quiet-route.md</code>, <code>reports/quiet-route.json</code> and <code>reports/quiet-route-audit.md</code>. Run it again with <code>npm run quiet-route:report</code>.
        </li>
      </ul>
    </section>
  );
}

export default function TrustPage() {
  return (
    <div className="wrap page">
      <PageHead eyebrow="How privacy works" title="What is hidden, from whom, and what still shows" lede={<>Invoices and payments are locked on your own device before they reach the chain. Each locked value has a list of who may unlock it. Here is the whole list.</>}>The exact list of who can read what, what still leaks, what each action costs the chain to compute, and who holds admin powers.</PageHead>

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

      <QuietRouteSection />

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

      <section className="stack" id="agent-identity" style={{ marginTop: 44 }}>
        <h2>Agent identity: who is asking</h2>
        <p className="lede">
          A verifier or an auditor can register an identity in the ERC-8004 Identity Registry on BSC testnet, so a merchant sees a name and an agent id next to a request instead of only an address. {IDENTITY_CAVEAT} Anyone can register any name; the name is the registrant&apos;s own words.
        </p>
        <div className="grid3">
          <div className="plain line">
            <h3>Merchants are never offered it</h3>
            <p className="muted" style={{ marginBottom: 0 }}>
              An identity is public and permanent. On a till&apos;s wallet it would tie a name to every sale&apos;s timing, every payer and every advance that wallet has. The app has no way to register one, and the MCP server refuses a wallet that owns or is paid by a till.
            </p>
          </div>
          <div className="plain line">
            <h3>What counts as registered</h3>
            <p className="muted" style={{ marginBottom: 0 }}>
              The address must both hold the identity and be its verified agent wallet. An identity minted by someone else and sent to an address does not count, so nobody can pin a name on you.
            </p>
          </div>
          <div className="plain line">
            <h3>The text is treated as hostile</h3>
            <p className="muted" style={{ marginBottom: 0 }}>
              Plain text with length limits, no links or images taken from the file, a deadline and a size limit. A file on QuietTill&apos;s own site is only believed for the agent ids it lists.
            </p>
          </div>
        </div>
        <p className="small muted">
          Registry:{" "}
          <a className="mono" href={addrUrl(IDENTITY_REGISTRY)} target="_blank" rel="noreferrer">
            {IDENTITY_REGISTRY}
          </a>
        </p>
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

      <section className="stack" style={{ marginTop: 44 }} id="inference">
        <h2>What an outsider could still infer</h2>
        <p className="muted">Every channel we looked at, whether we closed it, and what is left.</p>
        <div className="plain tablewrap">
          <table className="t">
            <thead>
              <tr>
                <th>Channel</th>
                <th>What it shows</th>
                <th>Where we stand</th>
              </tr>
            </thead>
            <tbody>
              {INFERENCE.map((r) => (
                <tr key={r.channel}>
                  <td><b>{r.channel}</b></td>
                  <td>{r.what}</td>
                  <td className="muted">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="stack" style={{ marginTop: 44 }} id="admin">
        <h2>Who holds which power</h2>
        <p className="muted">Today one test wallet holds the admin role and the lender role. The list below is exactly what that key can and cannot do.</p>
        <div className="plain tablewrap">
          <table className="t">
            <thead>
              <tr>
                <th>Contract</th>
                <th>Held by</th>
                <th>Can</th>
                <th>Cannot</th>
              </tr>
            </thead>
            <tbody>
              {ADMIN.map((r) => (
                <tr key={r.contract}>
                  <td><b>{r.contract}</b></td>
                  <td>{r.who}</td>
                  <td>{r.can}</td>
                  <td className="muted">{r.cannot}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 style={{ marginTop: 18 }}>Emergency stop, in this order</h3>
        <ol className="muted">
          {RUNBOOK.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
        <h3 style={{ marginTop: 18 }}>Before real money</h3>
        <div className="grid3">
          {MAINNET.map((l, i) => (
            <div key={l.title} className="plain line" style={{ ["--i" as string]: i }}>
              <h3>{l.title}</h3>
              <p className="muted" style={{ marginBottom: 0 }}>{l.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="stack" style={{ marginTop: 44 }} id="redteam">
        <h2>What we attacked, and what we found</h2>
        <p className="muted">Every row has a test in the repository. Fixed items have a test that failed before the fix.</p>
        <div className="plain tablewrap">
          <table className="t">
            <thead>
              <tr>
                <th>No.</th>
                <th>Where</th>
                <th>Severity</th>
                <th>Finding</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {FINDINGS.map((f) => (
                <tr key={f.id}>
                  <td className="mono">{f.id}</td>
                  <td>{f.area}</td>
                  <td>{f.severity}</td>
                  <td>{f.finding}</td>
                  <td className="muted">{f.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="stack" id="contracts" style={{ marginTop: 44 }}>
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
