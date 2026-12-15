import { Badge } from "@/components/ui/badge";
import { PROJECT_HEALTH, healthLabel } from "@/lib/projects";

/** How a card is doing, in the colour the health list gives it. */
export function HealthBadge({ health }: { health: string }) {
  const tone = PROJECT_HEALTH.find((option) => option.value === health)?.tone ?? "muted";
  return <Badge variant={tone}>{healthLabel(health)}</Badge>;
}
