import { Badge } from "@/components/ui/badge";
import { toneOf } from "@/lib/projects";

/**
 * A product line or a stage, in the colour its workspace gave it.
 *
 * Shared by the board and its settings page, which sit in different route
 * folders and must show the same thing. A tone is a key into the badge's own
 * variants, never a stored colour, so a workspace cannot pick one that is
 * unreadable in dark mode.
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
  return (
    <Badge variant={toneOf(tone)} className={className}>
      {children}
    </Badge>
  );
}
