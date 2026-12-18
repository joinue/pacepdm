import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EcosIcon, IssuesIcon, Upload } from "@/components/icons";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import type { TenantUserForAccess } from "@/lib/folder-access";
import type { SectionSwitches } from "@/lib/workspace-sections";

/**
 * Start something on Home (docs/plans/home-page.md): the actions people come
 * to Home to begin, each opening its dialog on the page it belongs to
 * (`?upload=1`, `?new=1`, `?report=1`, read by `useOpenOnQuery`). Each is
 * hidden without what its route needs; the server is still the check.
 */

export interface StartAction {
  key: string;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function startActions(
  caller: TenantUserForAccess,
  sections: SectionSwitches
): StartAction[] {
  const permissions = Array.isArray(caller.role?.permissions)
    ? (caller.role.permissions as string[])
    : [];
  const can = (p: string) => hasPermission(permissions, p);
  const actions: StartAction[] = [];
  if (can(PERMISSIONS.FILE_UPLOAD)) {
    actions.push({ key: "upload", label: "Upload files", href: "/vault?upload=1", icon: Upload });
  }
  if (can(PERMISSIONS.ECO_CREATE)) {
    actions.push({ key: "eco", label: "New ECO", href: "/ecos?new=1", icon: EcosIcon });
  }
  // Anyone can report an issue: the route asks for no permission.
  if (sections.issues) {
    actions.push({
      key: "issue",
      label: "Report an issue",
      href: "/issues?report=1",
      icon: IssuesIcon,
    });
  }
  return actions;
}

/** Check 1: there is an action this person can take. Pure, no queries. */
export function available(caller: TenantUserForAccess, sections: SectionSwitches): boolean {
  return startActions(caller, sections).length > 0;
}

export function StartSomething({
  caller,
  sections,
}: {
  caller: TenantUserForAccess;
  sections: SectionSwitches;
}) {
  const actions = startActions(caller, sections);
  if (actions.length === 0) return null;
  return (
    <nav aria-label="Start something" className="flex flex-wrap gap-2">
      {actions.map(({ key, label, href, icon: Icon }) => (
        <Link key={key} href={href} className={buttonVariants({ variant: "outline" })}>
          <Icon data-icon="inline-start" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
