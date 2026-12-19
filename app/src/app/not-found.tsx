import Link from "next/link";
import { Display } from "@/components/Display";
import { Clerk } from "@/components/Clerk";

export default function NotFound() {
  return (
    <section className="sect dark" style={{ minHeight: "70vh" }}>
      <div className="inner">
        <span className="eyebrow">Page not found</span>
        <Display as="h1" text="404" size="xl" fx="assemble" tone="paper" />
        <div className="row" style={{ gap: 28, marginTop: 28, alignItems: "flex-end" }}>
          <Clerk size={110} mood="sad" />
          <div className="stack">
            <p className="lede" style={{ margin: 0 }}>
              Clerk checked every drawer and this page is not in any of them. The link may be old, or mistyped.
            </p>
            <div className="row">
              <Link href="/" className="btn seal">
                Back to the front door
              </Link>
              <Link prefetch={false} href="/merchant" className="btn ghost">
                Open a till
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
