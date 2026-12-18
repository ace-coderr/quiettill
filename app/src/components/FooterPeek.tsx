import { Clerk } from "./Clerk";

/** Clerk's head peeking up over the bottom edge of the page, cut off by it. It blinks and rises a little on hover. */
export function FooterPeek() {
  return (
    <div className="peek" aria-hidden="true">
      <div className="peek-in">
        <Clerk crop="head" fluid look />
      </div>
    </div>
  );
}
