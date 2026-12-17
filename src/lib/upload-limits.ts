// A workspace's own limits on what may be uploaded, set in Admin, Settings,
// "File Management", and checked before any bytes move (the upload and
// new-version grants). Both are optional: an empty box means no limit beyond
// the platform's own 5 GB (MAX_UPLOAD_BYTES in vault-uploads.ts). No imports:
// the settings page, a client component, reads this file too.

/** The largest value the settings page accepts, in MB: the platform's own cap. */
export const MAX_UPLOAD_SIZE_MB_CEILING = 5 * 1024;

export interface UploadLimits {
  /** Bytes, or null for no workspace limit. */
  maxBytes: number | null;
  /** Lowercase extensions with their dot (".step"), or null to allow every type. */
  extensions: string[] | null;
}

/** Read the two settings from a tenant's `settings` object, ignoring anything malformed. */
export function uploadLimitsFrom(
  settings: Record<string, unknown> | null | undefined
): UploadLimits {
  const mb = settings?.maxUploadSizeMb;
  const maxBytes =
    typeof mb === "number" && Number.isFinite(mb) && mb > 0 ? Math.round(mb * 1024 * 1024) : null;
  const raw = settings?.allowedExtensions;
  const extensions = typeof raw === "string" ? parseExtensions(raw) : [];
  return { maxBytes, extensions: extensions.length > 0 ? extensions : null };
}

/** ".step, stp,  .PDF" -> [".step", ".stp", ".pdf"]. */
export function parseExtensions(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[\s,;]+/)
        .map((e) =>
          e
            .trim()
            .toLowerCase()
            .replace(/^\*?\.?/, "")
        )
        .filter(Boolean)
        .map((e) => `.${e}`)
    ),
  ];
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(dot).toLowerCase() : "";
}

const ADMIN_CAN_CHANGE = "An admin can change this in Admin, Settings.";

/** PACE's own cap on one file, whatever a workspace sets: 5 GB. */
const PLATFORM_MAX_BYTES = MAX_UPLOAD_SIZE_MB_CEILING * 1024 * 1024;

/** "6.2 GB" or "740 MB", for a refusal a person reads. */
function sizeInWords(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${Math.round(gb * 10) / 10} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/** Why the file is refused, by PACE's own 5 GB cap or this workspace's
 * limits, in a sentence for the person, or null. */
export function uploadLimitProblem(
  limits: UploadLimits,
  file: { fileName: string; size: number }
): string | null {
  if (file.size > PLATFORM_MAX_BYTES) {
    return `"${file.fileName}" is ${sizeInWords(file.size)}. A file can be at most 5 GB.`;
  }
  if (limits.extensions) {
    const ext = extensionOf(file.fileName);
    if (!limits.extensions.includes(ext)) {
      return `This workspace accepts only ${limits.extensions.join(", ")} files, so "${file.fileName}" cannot be uploaded. ${ADMIN_CAN_CHANGE}`;
    }
  }
  if (limits.maxBytes !== null && file.size > limits.maxBytes) {
    const mb = Math.round(limits.maxBytes / (1024 * 1024));
    return `"${file.fileName}" is larger than ${mb} MB, the largest file this workspace accepts. ${ADMIN_CAN_CHANGE}`;
  }
  return null;
}
