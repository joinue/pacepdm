/**
 * The one way an icon in this app is made. Every icon is drawn on the same
 * grid so they sit together: a 24×24 viewBox, a 2-unit stroke in the current
 * text colour, round caps and joins, no fill. Size one with a class
 * (`size-4`); the 24px default only applies where nothing sizes it. Pass
 * `strokeWidth` to make a small glyph heavier, as the checkbox tick does.
 *
 * Decorative by default (`aria-hidden`). An icon that is the only content of
 * a control still needs the control to carry the label, not the icon.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";

export type IconType = ComponentType<SVGProps<SVGSVGElement>>;

export function draw(name: string, art: ReactNode): IconType {
  function Icon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={24}
        height={24}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        {...props}
      >
        {art}
      </svg>
    );
  }
  Icon.displayName = `${name}Icon`;
  return Icon;
}
