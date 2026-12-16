/** Types for the plain-JS matcher, so src/lib/gates can import it. */
export declare const BOUNDED_TABLES: Set<string>;
export declare function findUnpagedReads(
  source: string
): Array<{ index: number; text: string; groups: RegExpExecArray }>;
