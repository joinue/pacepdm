/**
 * Pairing and diffing two BOMs' lines, for GET /api/boms/compare. Pure, so
 * the matching rules are testable without a database.
 */

/** A line as the comparison sees it: live identity, resolved cost and vendor. */
export interface CompareLine {
  id: string;
  itemNumber: string;
  partId: string | null;
  linkedBomId: string | null;
  partNumber: string | null;
  name: string;
  quantity: number;
  unit: string;
  unitCost: number | null;
  material: string | null;
  vendor: string | null;
  subAssembly: string | null;
}

const money = (v: number | null) => (v === null ? "—" : `$${v.toFixed(2)}`);

/** What differs between two matched lines, in words. */
export function diffLines(a: CompareLine, b: CompareLine): string[] {
  const diffs: string[] = [];
  if (a.quantity !== b.quantity) diffs.push(`qty: ${a.quantity} → ${b.quantity}`);
  if (a.unit !== b.unit) diffs.push(`unit: ${a.unit} → ${b.unit}`);
  if (a.itemNumber !== b.itemNumber) diffs.push(`item: ${a.itemNumber} → ${b.itemNumber}`);
  if (a.partNumber !== b.partNumber)
    diffs.push(`pn: ${a.partNumber || "—"} → ${b.partNumber || "—"}`);
  if (a.subAssembly !== b.subAssembly)
    diffs.push(`sub-assembly: ${a.subAssembly || "—"} → ${b.subAssembly || "—"}`);
  if (a.unitCost !== b.unitCost) diffs.push(`cost: ${money(a.unitCost)} → ${money(b.unitCost)}`);
  if ((a.material ?? null) !== (b.material ?? null))
    diffs.push(`material: ${a.material || "—"} → ${b.material || "—"}`);
  if ((a.vendor ?? null) !== (b.vendor ?? null))
    diffs.push(`vendor: ${a.vendor || "—"} → ${b.vendor || "—"}`);
  if (a.name !== b.name) diffs.push(`name: ${a.name} → ${b.name}`);
  return diffs;
}

/**
 * Pair each line of A with at most one line of B: by part, then by
 * sub-assembly, then by item number, then by name. Exported for tests.
 */
export function matchLines(a: CompareLine[], b: CompareLine[]): Map<string, CompareLine> {
  const taken = new Set<string>();
  const pairs = new Map<string, CompareLine>();
  const keys: Array<(l: CompareLine) => string | null> = [
    (l) => (l.partId ? `part:${l.partId}` : null),
    (l) => (l.linkedBomId ? `bom:${l.linkedBomId}` : null),
    (l) => (l.itemNumber ? `item:${l.itemNumber}` : null),
    (l) => (l.name ? `name:${l.name}` : null),
  ];
  for (const key of keys) {
    const index = new Map<string, CompareLine[]>();
    for (const line of b) {
      if (taken.has(line.id)) continue;
      const k = key(line);
      if (k) index.set(k, [...(index.get(k) ?? []), line]);
    }
    for (const line of a) {
      if (pairs.has(line.id)) continue;
      const k = key(line);
      const candidate = k ? index.get(k)?.find((c) => !taken.has(c.id)) : undefined;
      if (candidate) {
        pairs.set(line.id, candidate);
        taken.add(candidate.id);
      }
    }
  }
  return pairs;
}
