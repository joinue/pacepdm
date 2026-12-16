/**
 * The PACE PDM mark: a squared P drawn as one stroke, so every edge has the
 * same weight and the inside of each corner is concentric with the outside.
 *
 *   - `mark` (default) is drawn in the current text colour, so one logo
 *     serves light and dark with no theme lookup and no blank box while the
 *     page hydrates.
 *   - `tile` is the app icon: the P in white on a Pace purple rounded square,
 *     the same artwork as the favicon and home-screen icons
 *     (public/images/pdm-icon.svg, which is the master for those files).
 */
export function Logo({
  size = 28,
  variant = "mark",
  className = "",
}: {
  size?: number;
  variant?: "mark" | "tile";
  className?: string;
}) {
  if (variant === "tile") {
    return (
      // A static SVG asset: next/image adds nothing for a vector this small.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src="/images/pdm-icon.svg"
        alt="PACE PDM"
        width={size}
        height={size}
        className={`shrink-0 rounded-[22.37%] shadow-soft ${className}`}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      role="img"
      aria-label="PACE PDM"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M2.5 32V2.5H26a3.5 3.5 0 0 1 3.5 3.5v8.5a3.5 3.5 0 0 1-3.5 3.5H10.75"
        fill="none"
        stroke="currentColor"
        strokeWidth={5}
      />
    </svg>
  );
}
