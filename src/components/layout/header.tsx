"use client";

import { useState, useEffect, useMemo } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AdminIcon,
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  FileQuestion,
  Flag,
  Keyboard,
  Lock,
  LogOut,
  Menu,
  PanelLeft,
  ShieldCheck,
  Sparkles,
  User,
} from "@/components/icons";
import { FeedbackDialog } from "@/components/layout/feedback-dialog";
import { platformAdminHref, type FeedbackKind } from "@/lib/platform-feedback";
import { ShortcutsDialog, useShortcutsKey } from "@/components/layout/shortcuts-dialog";
import { adminItems, navGroups, visibleAdminItems } from "@/components/layout/nav-items";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { useNotifications } from "@/components/providers/notification-provider";
import { NOTIFICATION_TYPE_INFO, isNotificationType } from "@/lib/notification-types";
import { formatIssueNumber } from "@/lib/issues";
import { createClient } from "@/lib/supabase/client";
import { forgetPersonInBrowser } from "@/lib/person-browser-state";
import { useRouter, usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { UserAvatar } from "@/components/ui/user-avatar";
import { WorkspaceLogo } from "@/components/ui/workspace-logo";
import { toast } from "sonner";
import Link from "next/link";
import { GlobalSearch } from "@/components/layout/global-search";
import { useRecordCrumbValue } from "@/components/layout/record-crumb";
import { ThemeMenuItems } from "@/components/layout/theme-choice";

// Words that appear as a path segment but are not a page of their own. A page
// in the sidebar or the admin hub takes its crumb from there instead, so a new
// page never shows its URL slug ("lead-times") in the trail.
const breadcrumbLabels: Record<string, string> = {
  vault: "Vault",
  search: "Search",
  parts: "Parts",
  vendors: "Vendors",
  approvals: "Approvals",
  ecos: "ECOs",
  boms: "BOMs",
  "audit-log": "Audit Log",
  profile: "Profile",
  security: "Security",
  notifications: "Notifications",
  admin: "Admin",
  users: "Users",
  roles: "Roles",
  workflows: "Workflows",
  "approval-groups": "Approval Groups",
  lifecycle: "Lifecycle",
  metadata: "Metadata",
  settings: "Settings",
  sso: "SSO",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pageLabels = new Map(
  [...navGroups.flatMap((group) => group.items), ...adminItems].map((item) => [
    item.href,
    item.name,
  ])
);

// Badge colour and label per type come from the shared list, so a type
// added there shows up here without a second edit.
const typeBadge = (type: string) => {
  const info = isNotificationType(type) ? NOTIFICATION_TYPE_INFO[type] : null;
  return { tone: info?.tone ?? "muted", label: info?.label ?? type };
};

function formatRelativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  const diffSec = Math.floor(diffMs / 1000);

  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth}mo ago`;
  const diffYear = Math.floor(diffMonth / 12);
  return `${diffYear}y ago`;
}

export function Header({
  onMenuClick,
  desktopSidebarOpen = true,
}: {
  onMenuClick: () => void;
  desktopSidebarOpen?: boolean;
}) {
  const user = useTenantUser();
  const router = useRouter();
  const pathname = usePathname();
  const supabase = createClient();
  const {
    unreadCount,
    notifications,
    loading: loadingNotifs,
    refresh,
    markRead,
    markAllRead,
  } = useNotifications();

  const segments = pathname.split("/").filter(Boolean);
  const recordCrumb = useRecordCrumbValue();
  // Offered on the same rule the /admin fence admits by, so the entry never
  // leads to a refusal.
  const canAdmin = useMemo(
    () => visibleAdminItems(user.permissions).length > 0,
    [user.permissions]
  );

  // Some routes embed an entity id as the last segment (e.g. /boms/<uuid>).
  // Resolve that id to a human-friendly name so the breadcrumb shows
  // "BOMs > Widget Frame" instead of "BOMs > 3f2a...". Keyed by the parent
  // segment so we only fetch for routes we know how to resolve.
  const dynamicSegment = useMemo(() => {
    const segs = pathname.split("/").filter(Boolean);
    if (segs.length < 2) return null;
    const last = segs[segs.length - 1];
    const parent = segs[segs.length - 2];
    if (!UUID_RE.test(last)) return null;
    if (parent === "boms") return { id: last, endpoint: `/api/boms/${last}` };
    if (parent === "ecos") return { id: last, endpoint: `/api/ecos/${last}` };
    if (parent === "issues") return { id: last, endpoint: `/api/issues/${last}` };
    if (parent === "releases") return { id: last, endpoint: `/api/releases/${last}` };
    return null;
  }, [pathname]);

  // If the lookup fails the crumb stays an ellipsis: the page itself reports the
  // error, so the trail does not toast a second time. The id check drops a
  // name still held from the previous record while the next one loads.
  const { data: dynamicRecord } = useFetch<{
    id?: string;
    name?: string;
    title?: string;
    ecoNumber?: string;
    /** An issue's number. Its title is the page's heading, so the crumb is "ISS-0042". */
    number?: number;
  }>(dynamicSegment?.endpoint ?? null);
  const dynamicLabel =
    dynamicRecord && dynamicRecord.id === dynamicSegment?.id
      ? typeof dynamicRecord.number === "number"
        ? formatIssueNumber(dynamicRecord.number)
        : // An ECO goes by its number, as it does everywhere else.
          dynamicRecord.name || dynamicRecord.ecoNumber || dynamicRecord.title || null
      : null;

  const pathCrumbs: { label: string; href: string; onClick?: () => void }[] = segments.map(
    (seg, i) => {
      const isLast = i === segments.length - 1;
      const href = "/" + segments.slice(0, i + 1).join("/");
      // A page's crumb uses the name the sidebar or the admin hub gives it, so
      // /admin/projects reads "Board Setup", the card that led there, not
      // "projects".
      // A record's crumb is its name. Until that has loaded it is an ellipsis,
      // never the record's id: a 36-character id in the trail read as a fault.
      // An id with no resolver above is still never shown raw.
      const isRecord = isLast && dynamicSegment?.id === seg;
      const label = isRecord
        ? (dynamicLabel ?? "…")
        : UUID_RE.test(seg)
          ? "…"
          : (pageLabels.get(href) ?? breadcrumbLabels[seg] ?? seg);
      return {
        label,
        href,
      };
    }
  );

  // A record the page has open in a panel (a part on /parts) is the trail's
  // last crumb. The page's own crumb then closes it, rather than linking to
  // the page already showing.
  const crumbs =
    recordCrumb && pathCrumbs.length > 0
      ? [
          ...pathCrumbs.slice(0, -1),
          { ...pathCrumbs[pathCrumbs.length - 1], onClick: recordCrumb.close },
          { label: recordCrumb.label, href: `${pathname}#record` },
        ]
      : pathCrumbs;

  // On a phone the trail gives way to an iOS back link to the level above;
  // the page's own large title already says where you are.
  const up = crumbs.length > 1 ? crumbs[crumbs.length - 2] : null;

  const [notifOpen, setNotifOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [feedbackKind, setFeedbackKind] = useState<FeedbackKind | null>(null);
  useShortcutsKey(() => setShortcutsOpen(true));

  // Refresh notifications when popover opens
  useEffect(() => {
    if (notifOpen) {
      refresh();
    }
  }, [notifOpen, refresh]);

  async function handleMarkAllRead() {
    try {
      await markAllRead();
      toast.success("All notifications marked as read");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleClickNotification(notif: {
    id: string;
    isRead: boolean;
    link: string | null;
  }) {
    if (!notif.isRead) {
      await markRead(notif.id);
    }
    if (notif.link) {
      setNotifOpen(false);
      router.push(notif.link);
    }
  }

  async function handleSignOut() {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        toast.error(errorMessage(error));
        return;
      }
      forgetPersonInBrowser();
      router.refresh();
      router.push("/login");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    // Once the bar is 42rem wide, two equal sides around the search, so it
    // sits centered (as on joinue). Each side is at least as wide as what it
    // holds: the trail is never truncated to make room, the search narrows
    // instead and turns into an icon when it gets too narrow to read as a
    // field. Below that width, and on a phone, search is an icon beside the bell.
    <header className="@container/header h-12 shrink-0 flex items-center gap-0.5 px-3 sm:gap-3 sm:px-4">
      <div className="flex flex-auto items-center gap-1.5 min-w-0 @2xl/header:basis-0 @2xl/header:min-w-max @2xl/header:pr-3">
        {/* Mobile menu button */}
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
        >
          <Menu className="w-4 h-4" />
        </Button>
        {/* Desktop sidebar toggle */}
        <Button
          variant="ghost"
          size="icon"
          className="hidden lg:inline-flex shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onMenuClick}
          aria-label={desktopSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          aria-expanded={desktopSidebarOpen}
          title={`${desktopSidebarOpen ? "Collapse" : "Expand"} sidebar (\u2318\\)`}
        >
          <PanelLeft className="w-4 h-4" />
        </Button>
        {/* Workspace logo (phone, top-level pages): the breadcrumbs that carry it
            on wider screens are hidden, and a nested page needs the back link more. */}
        {!up && user.tenantLogoUrl && (
          <Link
            href="/"
            className="sm:hidden flex shrink-0 items-center"
            aria-label={user.tenantName}
          >
            <WorkspaceLogo name={user.tenantName} logoUrl={user.tenantLogoUrl} />
          </Link>
        )}
        {/* Back link (phone) */}
        {up && (
          <Link
            href={up.href}
            onClick={
              up.onClick
                ? (e) => {
                    e.preventDefault();
                    up.onClick?.();
                  }
                : undefined
            }
            className="sm:hidden flex min-w-0 items-center text-sm text-primary"
            aria-label={`Back to ${up.label}`}
          >
            <ChevronLeft className="size-5 shrink-0 -ml-1" aria-hidden="true" />
            <span className="truncate">{up.label}</span>
          </Link>
        )}
        {/* Breadcrumbs */}
        <nav className="hidden sm:flex items-center gap-1 text-sm text-muted-foreground min-w-0 overflow-hidden">
          <Link
            href="/"
            className="flex items-center gap-2 hover:text-foreground transition-colors shrink-0"
          >
            {user.tenantLogoUrl && (
              <WorkspaceLogo name={user.tenantName} logoUrl={user.tenantLogoUrl} size="sm" />
            )}
            {/* On a tight bar a workspace with a logo is shown by the logo
                alone: the page's title says where you are, and the search
                keeps its width. Without a logo the name stays. */}
            <span className={user.tenantLogoUrl ? "sr-only @4xl/header:not-sr-only" : undefined}>
              {user.tenantName}
            </span>
          </Link>
          {crumbs.map((crumb, i) => (
            <span
              key={crumb.href}
              className={`flex items-center gap-1 ${i === crumbs.length - 1 ? "min-w-0" : "shrink-0"}`}
            >
              <ChevronRight className="w-3 h-3 opacity-50 shrink-0" />
              {i === crumbs.length - 1 ? (
                // Capped against the bar's width only so a record name longer
                // than any screen can still give way rather than push the
                // bell off it.
                <span
                  className="truncate text-foreground font-semibold tracking-tight @2xl/header:max-w-[calc(100cqw-20rem)]"
                  title={crumb.label}
                >
                  {crumb.label}
                </span>
              ) : (
                <Link
                  href={crumb.href}
                  className="hover:text-foreground transition-colors"
                  onClick={
                    crumb.onClick
                      ? (e) => {
                          e.preventDefault();
                          crumb.onClick?.();
                        }
                      : undefined
                  }
                >
                  {crumb.label}
                </Link>
              )}
            </span>
          ))}
        </nav>
      </div>
      <GlobalSearch className="w-8 shrink-0 @2xl/header:w-auto @2xl/header:shrink @2xl/header:basis-120" />
      <div className="flex shrink-0 items-center justify-end gap-0.5 sm:gap-1.5 @2xl/header:flex-1 @2xl/header:basis-0 @2xl/header:min-w-max">
        {/* Notifications Popover */}
        <Popover open={notifOpen} onOpenChange={setNotifOpen}>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label={
                  unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
                }
                aria-haspopup="dialog"
                aria-expanded={notifOpen}
                className="text-muted-foreground hover:text-foreground relative"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 right-0.5 w-3.5 h-3.5 bg-primary text-primary-foreground text-4xs font-bold rounded-full flex items-center justify-center"
                  >
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
                {/* Screen-reader live region so assistive tech hears the
                    count change without having to re-enter the button. */}
                <span className="sr-only" aria-live="polite">
                  {unreadCount > 0
                    ? `${unreadCount} unread notifications`
                    : "No unread notifications"}
                </span>
              </Button>
            }
          />
          <PopoverContent
            align="end"
            sideOffset={8}
            aria-label="Notifications"
            className="w-[min(22rem,calc(100vw-1.5rem))] p-1.5 gap-0"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-2.5 pt-1.5 pb-2">
              <span className="text-sm font-semibold">Notifications</span>
              {unreadCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                  onClick={handleMarkAllRead}
                >
                  <CheckCheck className="w-3 h-3" />
                  Mark all read
                </Button>
              )}
            </div>
            {/* Notification list */}
            <ScrollArea className="max-h-100 overflow-auto">
              {loadingNotifs && notifications.length === 0 ? (
                <div className="flex flex-col" aria-busy="true" aria-label="Loading notifications">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-start gap-2.5 px-2.5 py-2.5">
                      <span className="block w-2 h-2 mt-1.5 shrink-0" />
                      <Skeleton className="w-6 h-6 mt-0.5 shrink-0 rounded-full" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-3.5 w-2/3" />
                        <Skeleton className="h-3 w-full" />
                        <Skeleton className="h-2.5 w-12" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : notifications.length === 0 ? (
                <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                  No notifications
                </div>
              ) : (
                <div className="flex flex-col" role="list">
                  {notifications.map((notif) => {
                    return (
                      <button
                        key={notif.id}
                        role="listitem"
                        aria-label={`${notif.isRead ? "" : "Unread: "}${notif.title}. ${notif.message}`}
                        className="flex items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none transition-colors duration-75 w-full"
                        onClick={() => handleClickNotification(notif)}
                      >
                        {/* Unread dot (hidden from AT — state is in the aria-label) */}
                        <div className="mt-1.5 shrink-0" aria-hidden="true">
                          {!notif.isRead ? (
                            <span className="block w-2 h-2 rounded-full bg-primary" />
                          ) : (
                            <span className="block w-2 h-2" />
                          )}
                        </div>
                        {/* Who did it; a bell for a system event, which nobody did */}
                        <UserAvatar
                          userId={notif.actor?.id}
                          name={notif.actor?.fullName}
                          fallback={notif.actor ? undefined : <Bell className="w-3 h-3" />}
                          className="w-6 h-6 mt-0.5 shrink-0"
                          fallbackClassName="text-4xs bg-foreground/8 text-foreground font-medium"
                        />
                        {/* Content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-sm font-medium truncate">{notif.title}</span>
                            <Badge
                              variant={typeBadge(notif.type).tone}
                              className="text-3xs h-4 px-1.5 shrink-0"
                            >
                              {typeBadge(notif.type).label}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground line-clamp-2">
                            {notif.message}
                          </p>
                          <span className="text-3xs text-muted-foreground/60 mt-0.5 block">
                            {formatRelativeTime(notif.createdAt)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
            {/* Footer */}
            <div className="px-2.5 pt-2 pb-1">
              <Link
                href="/notifications"
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                onClick={() => setNotifOpen(false)}
              >
                View all
              </Link>
            </div>
          </PopoverContent>
        </Popover>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                className="flex items-center gap-2 h-8 rounded-full px-1.5 @5xl/header:pr-3"
              >
                <UserAvatar
                  userId={user.id}
                  name={user.fullName}
                  className="w-6 h-6"
                  fallbackClassName="text-3xs bg-foreground/8 text-foreground font-medium"
                />
                {/* Your own name is the first thing to go on a narrower bar: the
                    avatar says who you are, and the menu names you. */}
                <span className="text-sm hidden @5xl/header:inline">{user.fullName}</span>
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-foreground">{user.fullName}</span>
                  <span className="text-xs text-muted-foreground font-normal">{user.email}</span>
                  <span className="text-2xs text-muted-foreground/60 font-normal mt-0.5">
                    {user.role}
                  </span>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {/* One entry per page of the person's own settings, so each is
                a click away rather than a tab inside Profile. */}
            <DropdownMenuItem onClick={() => router.push("/settings/profile")}>
              <User className="w-4 h-4 mr-2" />
              Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/settings/notifications")}>
              <Bell className="w-4 h-4 mr-2" />
              Notifications
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/settings/security")}>
              <Lock className="w-4 h-4 mr-2" />
              Security
            </DropdownMenuItem>
            {canAdmin && (
              <DropdownMenuItem onClick={() => router.push("/admin")}>
                <AdminIcon className="w-4 h-4 mr-2" />
                Admin
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <ThemeMenuItems />
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setShortcutsOpen(true)} aria-keyshortcuts="?">
              <Keyboard className="w-4 h-4 mr-2" />
              Keyboard shortcuts
              <DropdownMenuShortcut>?</DropdownMenuShortcut>
            </DropdownMenuItem>
            {/* The hub is a place to browse, so it opens beside the app. An
                article linked from a screen opens in a panel instead. */}
            <DropdownMenuItem onClick={() => window.open("/help", "_blank", "noopener")}>
              <FileQuestion className="w-4 h-4 mr-2" />
              Help center
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setFeedbackKind("bug")}>
              <Flag className="w-4 h-4 mr-2" />
              Report a bug
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setFeedbackKind("feature")}>
              <Sparkles className="w-4 h-4 mr-2" />
              Request a feature
            </DropdownMenuItem>
            {/* PACE's own back office, for the people in PACE_OPERATOR_EMAILS
                alone. It opens on its own subdomain, beside the app. */}
            {user.isPlatformAdmin && (
              <DropdownMenuItem
                onClick={() =>
                  window.open(platformAdminHref(window.location.host), "_blank", "noopener")
                }
              >
                <ShieldCheck className="w-4 h-4 mr-2" />
                Platform admin
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleSignOut}>
              <LogOut className="w-4 h-4 mr-2" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        <FeedbackDialog
          kind={feedbackKind}
          onOpenChange={(open) => !open && setFeedbackKind(null)}
        />
      </div>
    </header>
  );
}
