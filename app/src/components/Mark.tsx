import { glyph } from "@/lib/blockfont";

/** The QuietTill mark: a chamfered block "Q" with a till slot, vermilion on black. */
export function Mark({ size = 30 }: { size?: number }) {
  const q = glyph("Q")!;
  const s = 2.35;
  const tx = (32 - q.w * s) / 2;
  const ty = (32 - 10 * s) / 2;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M0 0h25l7 7v25H0z" fill="#000" />
      <path d={q.d} transform={`translate(${tx} ${ty}) scale(${s})`} fill="#ff4a1c" fillRule="evenodd" />
    </svg>
  );
}
