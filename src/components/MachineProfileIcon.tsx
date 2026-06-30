export function MachineProfileIcon({ size = 40 }: { size?: number }) {
  return (
    <svg
      className="machine-profile-icon"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden
    >
      <rect x="8" y="14" width="32" height="22" rx="3" fill="rgba(255,255,255,0.08)" />
      <rect x="11" y="17" width="26" height="14" rx="1.5" fill="rgba(59,130,246,0.2)" />
      <path
        d="M24 8v6M18 10l3 4M30 10l-3 4"
        stroke="rgba(191,219,254,0.9)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="24" cy="24" r="2.5" fill="#60a5fa" />
      <rect x="14" y="36" width="20" height="3" rx="1" fill="rgba(255,255,255,0.12)" />
    </svg>
  );
}
