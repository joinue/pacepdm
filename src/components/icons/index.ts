/**
 * Every icon in the app. Import from here: `import { Trash2, PartsIcon }
 * from "@/components/icons"`. Nothing imports an icon library; the
 * conventions linter fails on `lucide-react` (`icon-library-import`).
 *
 * components.json sets shadcn's `iconLibrary` to "none", so a component added
 * with `shadcn add` arrives with `<IconPlaceholder lucide="ChevronDownIcon" …>`
 * instead of an icon import. Swap each one for the icon here (drop the "Icon"
 * suffix: `<ChevronDown />`), drawing it first if it is missing.
 */
export type { IconType } from "./draw";
export * from "./icons";
export * from "./section-icons";
