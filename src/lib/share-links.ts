import { requestOrigin } from "@/lib/app-url";
import { publicEnv } from "@/lib/env";
import { selectAllIn } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";
import type { ShareResourceType, ShareTokenRow } from "@/lib/share-tokens";
import { shareLinkStatus, type ShareLinkStatus } from "@/lib/share-link-status";
import {
  attentionReasons,
  type AttentionReason,
  type LinkStanding,
} from "@/lib/share-link-attention";
import { loadLinkStandings } from "@/lib/share-link-standing";

/**
 * Share links as the people who manage them see them: who made each one,
 * what it points at by name, and whether it still works.
 */

/**
 * Absolute base URL for a share link. Prefers NEXT_PUBLIC_APP_URL; falls back
 * to the request origin so preview deployments and localhost both produce
 * working links. Never `http` for a real host: see lib/app-url.ts.
 */
export function shareLinkBase(request: Request): string {
  const explicit = publicEnv.appUrl;
  if (explicit) return explicit.replace(/\/$/, "");
  return requestOrigin(request);
}

/** A link as it is listed. Never carries the password hash. */
export interface ListedShareLink {
  id: string;
  url: string;
  resourceType: ShareResourceType;
  resourceId: string;
  /** Null when the record is gone. */
  resourceName: string | null;
  /** Where the record opens in the app; null when it is gone or has no page. */
  resourceHref: string | null;
  label: string | null;
  createdAt: string;
  /** Null when the person has left the workspace. */
  createdByName: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  status: ShareLinkStatus;
  accessCount: number;
  lastAccessedAt: string | null;
  allowDownload: boolean;
  hasPassword: boolean;
  includeWip: boolean;
  /** The supplier it was sent to (migration 094). Null when none was named. */
  vendorId: string | null;
  /** That supplier's name. Null when none was named. */
  vendorName: string | null;
  /**
   * Why this link needs a look (lib/share-link-attention.ts): revised since it
   * was last opened, now obsolete, not opened a week after it was made, or
   * about to expire. Only when asked for, and empty for a link that has ended.
   */
  attention?: AttentionReason[];
}

/** id → name, for the suppliers these links were sent to. */
async function vendorNames(
  db: ScopedDb,
  rows: Pick<ShareTokenRow, "vendorId">[]
): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((r) => r.vendorId).filter((v): v is string => !!v))];
  const vendors = await selectAllIn<{ id: string; name: string }>(ids, (chunk, from, to) =>
    db.from("vendors").select("id, name").in("id", chunk).order("id").range(from, to)
  );
  return new Map(vendors.map((v) => [v.id, v.name]));
}

/** id → full name, for the people who made these links. */
export async function shareLinkCreators(
  db: ScopedDb,
  rows: Pick<ShareTokenRow, "createdById">[]
): Promise<Map<string, string | null>> {
  const ids = [...new Set(rows.map((r) => r.createdById).filter((v): v is string => !!v))];
  const names = new Map<string, string | null>();
  if (ids.length === 0) return names;
  const users = await selectAllIn<{ id: string; fullName: string | null }>(ids, (chunk, from, to) =>
    db.from("tenant_users").select("id, fullName").in("id", chunk).order("id").range(from, to)
  );
  for (const u of users) names.set(u.id, u.fullName ?? null);
  return names;
}

interface Named {
  name: string;
  href: string | null;
}

/** `${type}:${id}` → what the link points at. A missing key means it is gone. */
async function resourceNames(db: ScopedDb, rows: ShareTokenRow[]): Promise<Map<string, Named>> {
  const idsOf = (type: ShareResourceType) => [
    ...new Set(rows.filter((r) => r.resourceType === type).map((r) => r.resourceId)),
  ];
  const named = new Map<string, Named>();

  const [files, boms, parts, releases, packages] = await Promise.all([
    selectAllIn<{ id: string; name: string; deletedAt: string | null }>(
      idsOf("file"),
      (chunk, from, to) =>
        db.from("files").select("id, name, deletedAt").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; name: string; revision: string | null; deletedAt: string | null }>(
      idsOf("bom"),
      (chunk, from, to) =>
        db
          .from("boms")
          .select("id, name, revision, deletedAt")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
    selectAllIn<{ id: string; partNumber: string; name: string; deletedAt: string | null }>(
      idsOf("part"),
      (chunk, from, to) =>
        db
          .from("parts")
          .select("id, partNumber, name, deletedAt")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
    selectAllIn<{ id: string; name: string }>(idsOf("release"), (chunk, from, to) =>
      db.from("releases").select("id, name").in("id", chunk).order("id").range(from, to)
    ),
    selectAllIn<{ id: string; name: string; deletedAt: string | null }>(
      idsOf("package"),
      (chunk, from, to) =>
        db
          .from("share_packages")
          .select("id, name, deletedAt")
          .in("id", chunk)
          .order("id")
          .range(from, to)
    ),
  ]);

  // A deleted record keeps its name in the list and loses its link.
  for (const f of files) {
    named.set(`file:${f.id}`, {
      name: f.name,
      href: f.deletedAt ? null : `/vault?fileId=${f.id}`,
    });
  }
  for (const b of boms) {
    named.set(`bom:${b.id}`, {
      name: b.revision ? `${b.name} (Rev ${b.revision})` : b.name,
      href: b.deletedAt ? null : `/boms/${b.id}`,
    });
  }
  for (const p of parts) {
    named.set(`part:${p.id}`, {
      name: `${p.partNumber} ${p.name}`.trim(),
      href: p.deletedAt ? null : `/parts?partId=${p.id}`,
    });
  }
  // A package lives on the Shared page.
  for (const p of packages) {
    named.set(`package:${p.id}`, {
      name: p.name,
      href: p.deletedAt ? null : `/shared?package=${p.id}`,
    });
  }
  for (const r of releases) {
    named.set(`release:${r.id}`, { name: r.name, href: `/releases/${r.id}` });
  }
  return named;
}

/** Rows as they are listed, with creators and (when asked) what each points at. */
export async function listShareLinks(
  db: ScopedDb,
  rows: ShareTokenRow[],
  options: { base: string; withResources?: boolean; withAttention?: boolean; nowMs?: number }
): Promise<ListedShareLink[]> {
  const nowMs = options.nowMs ?? Date.now();
  const [creators, vendors, named, standings] = await Promise.all([
    shareLinkCreators(db, rows),
    vendorNames(db, rows),
    options.withResources ? resourceNames(db, rows) : Promise.resolve(new Map<string, Named>()),
    options.withAttention
      ? loadLinkStandings(
          db.unscoped("loadLinkStandings takes a raw client and filters by the tenantId passed in"),
          db.tenantId,
          // Only a link that still works can need attention.
          rows.filter((r) => shareLinkStatus(r, nowMs) === "active")
        )
      : Promise.resolve(new Map<string, LinkStanding>()),
  ]);
  return rows.map((row) => {
    const resource = named.get(`${row.resourceType}:${row.resourceId}`);
    return {
      id: row.id,
      url: `${options.base}/share/${row.token}`,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      resourceName: resource?.name ?? null,
      resourceHref: resource?.href ?? null,
      label: row.label,
      createdAt: row.createdAt,
      createdByName: row.createdById ? (creators.get(row.createdById) ?? null) : null,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      status: shareLinkStatus(row, nowMs),
      accessCount: row.accessCount,
      lastAccessedAt: row.lastAccessedAt,
      allowDownload: row.allowDownload,
      hasPassword: !!row.passwordHash,
      includeWip: row.includeWip,
      vendorId: row.vendorId ?? null,
      vendorName: row.vendorId ? (vendors.get(row.vendorId) ?? null) : null,
      ...(options.withAttention
        ? {
            attention: attentionReasons(
              { ...row, status: shareLinkStatus(row, nowMs) },
              standings.get(row.id),
              nowMs
            ),
          }
        : {}),
    };
  });
}
