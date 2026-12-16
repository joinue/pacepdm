/**
 * Is the file being checked in plausibly the next version of the file it
 * replaces?
 *
 * Check-in took any file as the next version: a STEP export checked in over a
 * drawing became "version 4" of the drawing, with nothing said. This compares
 * the two names. It only ever warns; the person may know something this does
 * not (a renamed export, a re-saved copy).
 *
 *   type  the extensions differ: almost always the wrong file. The dialog
 *         asks for a deliberate yes.
 *   name  same type, different name: often fine ("bracket (1).pdf"), worth a
 *         line saying which name the version is stored under.
 *
 * No imports: safe in client components.
 */
export interface CheckinMismatch {
  kind: "type" | "name";
  message: string;
}

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

export function checkinMismatch(existingName: string, chosenName: string): CheckinMismatch | null {
  const existing = existingName.trim();
  const chosen = chosenName.trim();
  if (!existing || !chosen || existing.toLowerCase() === chosen.toLowerCase()) return null;

  const was = extensionOf(existing);
  const now = extensionOf(chosen);
  if (was !== now) {
    return {
      kind: "type",
      message:
        `"${chosen}" is ${now ? `a .${now} file` : "a file with no extension"}, and this would become ` +
        `the next version of "${existing}"${was ? `, a .${was} file` : ""}. That is usually the wrong file.`,
    };
  }
  return {
    kind: "name",
    message: `"${chosen}" will be stored as the next version of "${existing}", under that name.`,
  };
}
