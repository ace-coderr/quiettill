import Link from "next/link";
import { Display } from "@/components/Display";
import { Hero } from "@/components/hero/Hero";
import { Closing, Faq, Steps4, WhoSees } from "./HomeSections";
import { LiveTilesIsland, SplitIsland } from "./HomeIslands";

export default function Home() {
  return (
    <>
      <Hero />

      <section className="sect white" aria-labelledby="quiet-h">
        <div className="inner">
          <div className="kicker">
            <span className="no">01</span>
            <span className="eyebrow">Why it exists</span>
          </div>
          <div id="quiet-h">
            <Display as="h2" text="Get paid. Stay quiet." size="xl" fx="wipe" />
          </div>
          <div className="duo" style={{ marginTop: 40 }}>
            <div className="cut" data-reveal>
              <h3>The problem</h3>
              <p>On a public chain every sale, every balance and every loan can be read by anyone. A competitor can watch your takings. A landlord can see your cash. A lender sees everything or nothing.</p>
            </div>
            <div className="cut" data-reveal style={{ ["--d" as string]: 1 } as React.CSSProperties}>
              <h3>The promise</h3>
              <p>Invoices and payments are locked on your own device before they reach the chain. Each locked value has a list of who may unlock it, and the contracts compute on the locked numbers without ever opening them.</p>
            </div>
          </div>
          <div style={{ marginTop: 40 }}>
            <LiveTilesIsland />
          </div>
          <div style={{ marginTop: 48 }}>
            <h3 style={{ fontSize: "1.4rem" }}>The same record, from two seats</h3>
            <p className="muted" style={{ maxWidth: "60ch" }}>
              Real values from a live till. The first panel is everything a stranger can read. The second is what the owner can unlock.
            </p>
            <SplitIsland />
          </div>
        </div>
      </section>

      <section className="sect dark" aria-labelledby="how-h">
        <div className="inner">
          <div className="kicker">
            <span className="no">02</span>
            <span className="eyebrow">Four steps</span>
          </div>
          <div id="how-h">
            <Display as="h2" text="How it works" size="xl" fx="wipe" tone="paper" />
          </div>
          <div style={{ marginTop: 40 }}>
            <Steps4 />
          </div>
          <div className="row" style={{ marginTop: 36 }}>
            <Link href="/tour" className="btn seal">
              Walk through it with live data
            </Link>
            <Link href="/try" className="btn ghost">
              Try it yourself
            </Link>
          </div>
        </div>
      </section>

      <div className="band" data-band aria-hidden="true">
        <div className="bars-layer">
          {Array.from({ length: 46 }, (_, i) => (
            <i key={i} style={{ height: `${46 + ((i * 37) % 54)}%`, alignSelf: "flex-end" }} />
          ))}
        </div>
        <div className="bars-layer b2">
          {Array.from({ length: 46 }, (_, i) => (
            <i key={i} style={{ height: `${30 + ((i * 53) % 60)}%`, alignSelf: "flex-start" }} />
          ))}
        </div>
        <div className="strip" />
      </div>

      <section className="sect on-seal" aria-labelledby="who-h">
        <div className="inner">
          <div className="kicker">
            <span className="no">03</span>
            <span className="eyebrow">The permission list</span>
          </div>
          <div id="who-h">
            <Display as="h2" text="Who sees what" size="xl" fx="wipe" />
          </div>
          <p className="lede" style={{ margin: "24px 0 32px" }}>
            Solid means can read. Dashed means locked. The same table as the privacy page, shortened.
          </p>
          <WhoSees />
          <p style={{ marginTop: 28 }}>
            <Link href="/trust" className="btn">
              Read the full list
            </Link>
          </p>
        </div>
      </section>

      <section className="sect white" aria-labelledby="faq-h">
        <div className="inner">
          <div className="kicker">
            <span className="no">04</span>
            <span className="eyebrow">Straight answers</span>
          </div>
          <div id="faq-h">
            <Display as="h2" text="Questions" size="xl" fx="wipe" />
          </div>
          <div style={{ marginTop: 36 }}>
            <Faq />
          </div>
        </div>
      </section>

      <Closing />
    </>
  );
}
