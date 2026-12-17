/**
 * Projects and vendors for global search: every match read, scored by
 * `record-score.ts`, the best kept. Server only. Issues are the same shape,
 * in `searchIssues` (lib/issue-store.ts).
 */

import { listItems } from "@/lib/project-store";
import { projectHref } from "@/lib/projects";
import { everyMatch } from "@/lib/search/every-match";
import { projectSearchScore, vendorSearchScore } from "@/lib/search/record-score";
import type { ProjectResult, VendorResult } from "@/lib/search/results";
import type { ScopedDb } from "@/lib/tenant-db";
import { vendorHref } from "@/lib/vendor-links";

interface SearchedProject {
  id: string;
  name: string;
  customerName: string | null;
  stageId: string;
  archivedAt: string | null;
  updatedAt: string;
}

export async function searchProjects(
  db: ScopedDb,
  term: string,
  limit: number
): Promise<ProjectResult[]> {
  const rows = await everyMatch<SearchedProject>(db, {
    table: "projects",
    select: "id, name, customerName, stageId, archivedAt, updatedAt",
    columns: ["name", "customerName"],
    term,
  });
  const best = rows
    .map((project) => ({ project, score: projectSearchScore(term, project) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.project.updatedAt.localeCompare(a.project.updatedAt))
    .slice(0, limit);
  if (best.length === 0) return [];

  // The stage, for the row's second line: where the project stands.
  const stages = new Map(
    (await listItems(db, "project_stages", true)).map((stage) => [stage.id, stage.name])
  );
  return best.map(({ project, score }) => ({
    id: project.id,
    name: project.name,
    customerName: project.customerName,
    stage: stages.get(project.stageId) ?? null,
    archived: !!project.archivedAt,
    updatedAt: project.updatedAt,
    href: projectHref(project.id),
    searchScore: score,
  }));
}

interface SearchedVendor {
  id: string;
  name: string;
  contactName: string | null;
  website: string | null;
  updatedAt: string | null;
}

export async function searchVendors(
  db: ScopedDb,
  term: string,
  limit: number
): Promise<VendorResult[]> {
  const rows = await everyMatch<SearchedVendor>(db, {
    table: "vendors",
    select: "id, name, contactName, website, updatedAt",
    columns: ["name", "contactName"],
    term,
  });
  return rows
    .map((vendor) => ({ vendor, score: vendorSearchScore(term, vendor) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.vendor.name.localeCompare(b.vendor.name))
    .slice(0, limit)
    .map(({ vendor, score }) => ({
      id: vendor.id,
      name: vendor.name,
      contactName: vendor.contactName,
      website: vendor.website,
      href: vendorHref(vendor.id),
      searchScore: score,
    }));
}
