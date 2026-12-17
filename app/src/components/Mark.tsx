/** The QuietTill mark: a till receipt with a torn edge and a sealed line. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M6 2h20v26l-2.5-2-2.5 2-2.5-2-2.5 2-2.5-2-2.5 2-2.5-2L6 28z" fill="#fdfbf5" stroke="#151822" strokeWidth="2" strokeLinejoin="round" />
      <rect x="10" y="8" width="12" height="2.6" fill="#151822" />
      <rect x="10" y="13" width="8" height="2.6" fill="#151822" />
      <rect x="10" y="18" width="12" height="3.4" fill="#c73a1f" />
    </svg>
  );
}
