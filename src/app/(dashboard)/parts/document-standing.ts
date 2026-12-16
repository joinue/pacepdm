import { releaseStanding } from "@/lib/released-version";
import type { PartDocument } from "./parts-types";

/**
 * What a document's row says about it: its revision and state, and, when the
 * newest check-in is not the released one, that a released version exists.
 *
 * `warn` marks the two cases someone building the part must not miss: a
 * document that was never released on a part that is, and an obsolete one.
 */
export function documentStanding(
  file: PartDocument,
  partIsReleased: boolean
): { text: string; warn: boolean } {
  const standing = releaseStanding(file);
  const released = file.releasedRevision ? `Rev ${file.releasedRevision}` : "a released version";
  switch (standing.kind) {
    case "released":
      return {
        text: `Rev ${file.releasedRevision ?? file.revision} · Released`,
        warn: false,
      };
    case "in-work":
      return standing.releasedVersion === standing.currentVersion
        ? {
            text: `${released} · Released, reopened for Rev ${file.revision}`,
            warn: false,
          }
        : {
            text: `Rev ${file.revision} · ${file.lifecycleState} — released ${released} available`,
            warn: false,
          };
    case "obsolete":
      return { text: `Rev ${file.revision} · Obsolete — do not build from this`, warn: true };
    case "never-released":
      return partIsReleased
        ? {
            text: `Rev ${file.revision} · ${file.lifecycleState} — never released, though the part is`,
            warn: true,
          }
        : { text: `Rev ${file.revision} · ${file.lifecycleState}`, warn: false };
  }
}
