import * as inPage from "@/components/icons/icons";
import * as sections from "@/components/icons/section-icons";
import type { IconType } from "@/components/icons";

/**
 * Every icon the app draws, by the name you import it under. Read from the
 * modules themselves, so an icon added there shows up here with no edit.
 */
function entries(module: Record<string, unknown>) {
  return Object.entries(module)
    .filter((entry): entry is [string, IconType] => typeof entry[1] === "function")
    .sort(([a], [b]) => a.localeCompare(b));
}

function Grid({ icons }: { icons: [string, IconType][] }) {
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
      {icons.map(([name, Icon]) => (
        <li
          key={name}
          className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5"
        >
          <Icon className="size-5 shrink-0" />
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-mono text-xs text-muted-foreground" title={name}>
            {name}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function IconGallery() {
  const sectionIcons = entries(sections);
  const pageIcons = entries(inPage);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Sections ({sectionIcons.length}): the sidebar and admin pages. Use these wherever a page
          shows one of the app&apos;s own things.
        </p>
        <Grid icons={sectionIcons} />
      </div>
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          In-page ({pageIcons.length}): actions and states. Import from{" "}
          <code className="rounded bg-muted px-1 font-mono text-xs">@/components/icons</code>; draw
          a missing one there with{" "}
          <code className="rounded bg-muted px-1 font-mono text-xs">draw()</code>.
        </p>
        <Grid icons={pageIcons} />
      </div>
    </div>
  );
}
