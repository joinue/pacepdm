import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_HEALTH,
  DEFAULT_PROJECT_STAGES,
  DEFAULT_PROJECT_TYPE,
  PROJECT_CHANGE_KINDS,
  PROJECT_HEALTH,
  PROJECT_SOURCING,
  PROJECT_TONES,
  healthLabel,
  isProjectHealth,
  isProjectSourcing,
  isProjectTone,
  customColourOf,
  isBoardColour,
  CUSTOM_COLOUR_START,
  toneOf,
} from "./projects";

/**
 * Migrations are pasted by hand and never executed by the test suite, so the
 * only way a constant here and a CHECK or a seed there stay in step is a test
 * that reads the SQL. A stage the app offers and the database rejects is a
 * 500 on the first card someone tries to move.
 */
const MIGRATION = readFileSync(
  join(__dirname, "..", "..", "supabase", "migrations", "migration-066-project-board.sql"),
  "utf8"
);

/** The quoted values of `CHECK ("column" ... IN ('A','B'))` for one constraint. */
function checkValues(constraint: string): string[] {
  const start = MIGRATION.indexOf(`ADD CONSTRAINT "${constraint}"`);
  expect(start, `constraint ${constraint} not found in migration 066`).toBeGreaterThan(-1);
  const list = MIGRATION.slice(start).match(/IN \(([^)]+)\)/);
  expect(list, `constraint ${constraint} has no IN (...) list`).not.toBeNull();
  return [...list![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

describe("project health", () => {
  it("defaults to on track", () => {
    expect(DEFAULT_HEALTH).toBe("ON_TRACK");
    expect(isProjectHealth(DEFAULT_HEALTH)).toBe(true);
  });

  it("recognises its own values and nothing else", () => {
    for (const h of PROJECT_HEALTH) expect(isProjectHealth(h.value)).toBe(true);
    expect(isProjectHealth("ON_HOLD")).toBe(false);
    expect(isProjectHealth("on_track")).toBe(false);
  });

  it("labels a value, and falls back to the raw value for one it does not know", () => {
    expect(healthLabel("AT_RISK")).toBe("At risk");
    expect(healthLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });

  it("gives every health a tone the badge can draw", () => {
    for (const h of PROJECT_HEALTH) expect(isProjectTone(h.tone)).toBe(true);
  });

  it("matches the CHECK constraint in migration 066", () => {
    expect(checkValues("projects_health_check")).toEqual(PROJECT_HEALTH.map((h) => h.value));
  });
});

describe("project sourcing", () => {
  it("recognises built and sourced only", () => {
    expect(isProjectSourcing("BUILT")).toBe(true);
    expect(isProjectSourcing("SOURCED")).toBe(true);
    expect(isProjectSourcing("MIXED")).toBe(false);
  });

  it("matches the CHECK constraint in migration 066", () => {
    expect(checkValues("projects_sourcing_check")).toEqual(PROJECT_SOURCING.map((s) => s.value));
  });
});

describe("project history kinds", () => {
  it("match the CHECK constraint in migration 066", () => {
    expect(checkValues("project_changes_kind_check")).toEqual([...PROJECT_CHANGE_KINDS]);
  });
});

describe("project tones", () => {
  it("has no duplicates", () => {
    expect(new Set(PROJECT_TONES).size).toBe(PROJECT_TONES.length);
  });

  it("does not count a custom colour as a named tone", () => {
    expect(isProjectTone("#6B7280")).toBe(false);
    expect(toneOf("#6B7280")).toBe("muted");
  });
});

describe("custom colours", () => {
  it("takes # and six hex digits, and stores them in lower case", () => {
    expect(customColourOf("#6B7280")).toBe("#6b7280");
    expect(customColourOf("#00a3e0")).toBe("#00a3e0");
  });

  it.each([
    ["a named tone", "purple"],
    ["a colour name", "red"],
    ["three digits", "#fff"],
    ["eight digits", "#11223344"],
    ["no hash", "6b7280"],
    ["a letter that is not hex", "#6b728g"],
    ["a colour with something after it", "#6b7280; background: url(x)"],
    ["a colour on its second line", "x\n#6b7280"],
    ["nothing", ""],
  ])("is not %s", (_what, value) => {
    expect(customColourOf(value)).toBeNull();
  });

  it("is null for a missing tone", () => {
    expect(customColourOf(null)).toBeNull();
    expect(customColourOf(undefined)).toBeNull();
  });

  it("lets a tone hold a named tone or a custom colour, and nothing else", () => {
    for (const tone of PROJECT_TONES) expect(isBoardColour(tone)).toBe(true);
    expect(isBoardColour("#6B7280")).toBe(true);
    expect(isBoardColour("teal")).toBe(false);
    expect(isBoardColour("#fff")).toBe(false);
  });

  it("starts the picker on a colour the board accepts", () => {
    expect(customColourOf(CUSTOM_COLOUR_START)).toBe(CUSTOM_COLOUR_START);
  });
});

describe("DEFAULT_PROJECT_TYPE", () => {
  // Read like MIGRATION above: a constant here and a seed there stay in step
  // only if a test reads the SQL.
  const MIGRATION_068 = readFileSync(
    join(process.cwd(), "supabase", "migrations", "migration-068-project-types.sql"),
    "utf8"
  );

  it("has a colour the badge can draw", () => {
    expect(isProjectTone(DEFAULT_PROJECT_TYPE.tone)).toBe(true);
  });

  it("is what migration 068 gives every existing workspace", () => {
    const seed = MIGRATION_068.match(
      /SELECT gen_random_uuid\(\)::text, t\."id", '([^']+)', '([^']+)', 0, (true|false)/
    );
    expect(seed, "the seed row in migration 068").not.toBeNull();
    expect({ name: seed![1], tone: seed![2], stageApproval: seed![3] === "true" }).toEqual(
      DEFAULT_PROJECT_TYPE
    );
  });

  it("keeps a new type's own default the other way: no approver", () => {
    expect(MIGRATION_068).toMatch(/"stageApproval" boolean NOT NULL DEFAULT false/);
  });
});

describe("DEFAULT_PROJECT_STAGES", () => {
  it("has unique names, in order", () => {
    const names = DEFAULT_PROJECT_STAGES.map((s) => s.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(DEFAULT_PROJECT_STAGES.map((s) => s.sortOrder)).toEqual(
      DEFAULT_PROJECT_STAGES.map((_, i) => i)
    );
  });

  it("ends in the one done stage", () => {
    const done = DEFAULT_PROJECT_STAGES.filter((s) => s.isDone);
    expect(done).toHaveLength(1);
    expect(DEFAULT_PROJECT_STAGES.at(-1)).toBe(done[0]);
  });

  it("uses tones the badge can draw", () => {
    for (const stage of DEFAULT_PROJECT_STAGES) {
      expect(isProjectTone(stage.tone), `${stage.name} has unknown tone ${stage.tone}`).toBe(true);
    }
  });

  it("does not call a stage Released, which already means something in PACE", () => {
    expect(DEFAULT_PROJECT_STAGES.map((s) => s.name)).not.toContain("Released");
  });

  it("is what migration 066 gives every existing workspace", () => {
    // The seed is the only VALUES list in the migration whose rows are
    // (name, tone, sortOrder, isDone).
    const rows = [
      ...MIGRATION.matchAll(/\(\s*'([^']+)',\s*'([^']+)',\s*(\d+),\s*(true|false)\s*\)/g),
    ];
    const seeded = rows.map((m) => ({
      name: m[1],
      tone: m[2],
      sortOrder: Number(m[3]),
      isDone: m[4] === "true",
    }));
    expect(seeded).toEqual(DEFAULT_PROJECT_STAGES);
  });
});

describe("migration 066", () => {
  it("turns RLS on for every table it creates", () => {
    const created = [...MIGRATION.matchAll(/CREATE TABLE IF NOT EXISTS "([a-z_]+)"/g)].map(
      (m) => m[1]
    );
    expect(created.length).toBe(10);
    for (const table of created) {
      expect(
        new RegExp(`ALTER TABLE "${table}"\\s+ENABLE ROW LEVEL SECURITY`).test(MIGRATION),
        `${table} is created without RLS`
      ).toBe(true);
    }
  });

  it("seeds no workspace-specific data", () => {
    // Product lines, people and the settings row are entered by the
    // workspace. The only INSERT is the default stages.
    const inserts = [...MIGRATION.matchAll(/^INSERT INTO "([a-z_]+)"/gm)].map((m) => m[1]);
    expect(inserts).toEqual(["project_stages"]);
  });
});
