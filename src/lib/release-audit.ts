import { logAudit } from "@/lib/audit";
import type { ReleaseRow } from "@/lib/releases";

/**
 * The audit row for a release that was built, on the ECO it came from, so the
 * ECO's history says a release exists and what it holds (AUD-003 AUD-5).
 * Used by implement and by the rebuild route, which marks itself `rebuilt`.
 */
export async function auditReleaseCreated(
  actor: { id: string; tenantId: string },
  ecoNumber: string,
  release: ReleaseRow
): Promise<void> {
  const { manifest } = release;
  await logAudit({
    tenantId: actor.tenantId,
    userId: actor.id,
    action: "release.create",
    entityType: "eco",
    entityId: release.ecoId,
    details: {
      ecoNumber,
      releaseId: release.id,
      name: release.name,
      parts: manifest.parts.length,
      files: manifest.files.length,
      boms: manifest.boms.length,
      ...(manifest.excludedFiles?.length
        ? { filesNotReleased: manifest.excludedFiles.map((f) => f.fileName) }
        : {}),
      ...(manifest.rebuiltAt ? { rebuilt: true } : {}),
    },
  });
}
