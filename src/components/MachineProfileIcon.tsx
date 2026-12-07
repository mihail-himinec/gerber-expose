/** Laser exposure head over a work bed — themeable via currentColor / --accent. */
export function MachineProfileIcon({ size = 40 }: { size?: number }) {
  return (
    <svg
      className="machine-profile-icon"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      aria-hidden
    >
      <rect
        x="8"
        y="30"
        width="32"
        height="8"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
        opacity="0.55"
      />
      <path
        d="M12 30V26h24v4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
        opacity="0.4"
      />
      <path
        d="M10 18h28"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        opacity="0.45"
      />
      <rect
        x="19"
        y="12"
        width="10"
        height="10"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path d="M22 22h4l1.5 4h-7L22 22z" fill="currentColor" opacity="0.85" />
      <path
        className="machine-profile-icon__beam"
        d="M24 26.5v7.5"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle className="machine-profile-icon__beam" cx="24" cy="35.5" r="1.6" />
    </svg>
  );
}
