import { markPaths } from "@/lib/wordmark";

/** The QuietTill mark: the Tektur "Q" in vermilion on a black plate with one cut corner. */
export function Mark({ size = 30 }: { size?: number }) {
  const m = markPaths(32);
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d={m.plate} fill="#000" />
      <path d={m.q} transform={m.transform} fill="#ff4a1c" fillRule="evenodd" />
    </svg>
  );
}
