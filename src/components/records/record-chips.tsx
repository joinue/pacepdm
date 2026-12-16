import Link from "next/link";
import { EcosIcon, FileText, PartsIcon, ReleasesIcon, type IconType } from "@/components/icons";
import { unnamedRecordLabel, type RecordKind, type RecordRef } from "@/lib/record-refs";
import { cn } from "@/lib/utils";

export const RECORD_ICONS: Record<RecordKind, IconType> = {
  part: PartsIcon,
  file: FileText,
  eco: EcosIcon,
  release: ReleasesIcon,
};

/**
 * The records a post or an issue is about, each a link to the record itself.
 *
 * A record the reader was not given the name of (a file in a folder they
 * cannot open) is shown as that, and is not a link: they are told one is
 * named, which is true, and nothing else.
 */
export function RecordChips({
  refs,
  className,
}: {
  refs: readonly RecordRef[] | undefined;
  className?: string;
}) {
  if (!refs || refs.length === 0) return null;
  const chip =
    "flex max-w-full min-w-0 items-center gap-1.5 rounded-control bg-fill px-2.5 py-1 text-xs sm:max-w-72";

  return (
    <ul className={cn("flex flex-wrap gap-2", className)}>
      {refs.map((ref) => {
        const Icon = RECORD_ICONS[ref.kind];
        const label = ref.label ?? unnamedRecordLabel(ref.kind);
        return (
          <li key={`${ref.kind}-${ref.id}`} className="max-w-full min-w-0">
            {ref.href ? (
              <Link
                href={ref.href}
                title={label}
                className={cn(
                  chip,
                  "font-medium transition-colors outline-none hover:bg-fill-hover focus-visible:ring-4 focus-visible:ring-focus-ring"
                )}
              >
                <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{label}</span>
              </Link>
            ) : (
              <span className={cn(chip, "text-muted-foreground")}>
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
