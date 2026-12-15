import { Badge } from "@/components/ui/badge";
import { customColourOf, toneOf } from "@/lib/projects";

/**
 * A product line or a stage, in the colour its workspace gave it.
 *
 * Shared by the board and its settings page, which sit in different route
 * folders and must show the same thing.
 *
 * A named tone is a key into the badge's own variants, which the theme draws
 * correctly in light and dark. A custom colour is the workspace's own data,
 * as a lifecycle state's colour is, so it is the one place here a style
 * attribute carries a colour. The label stays in the theme's text colour and
 * the custom colour is only a tint behind it and a dot beside it: a
 * workspace can pick navy or pale yellow and the name is still readable in
 * both themes, which colouring the text itself would not survive.
 */
export function ToneBadge({
  tone,
  className,
  children,
}: {
  tone: string | null | undefined;
  className?: string;
  children: React.ReactNode;
}) {
  const custom = customColourOf(tone);
  if (custom) {
    return (
      <Badge
        variant="outline"
        className={className}
        style={{
          backgroundColor: `color-mix(in oklab, ${custom} 16%, transparent)`,
          borderColor: `color-mix(in oklab, ${custom} 55%, transparent)`,
        }}
      >
        <span
          aria-hidden="true"
          data-slot="tone-dot"
          className="size-2 shrink-0 rounded-full ring-1 ring-foreground/15"
          style={{ backgroundColor: custom }}
        />
        {children}
      </Badge>
    );
  }
  return (
    <Badge variant={toneOf(tone)} className={className}>
      {children}
    </Badge>
  );
}
