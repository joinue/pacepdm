import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";
import path from "path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Two projects, because the two kinds of test want different environments and
 * paying jsdom's startup cost for pure-logic tests makes the suite slow enough
 * that people stop running it.
 *
 *   unit       — *.test.ts   in node. Engines, route handlers, helpers.
 *   component  — *.test.tsx  in jsdom with Testing Library. Interactive UI.
 *
 * See docs/decisions/testing-strategy.md for what belongs in each.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    globals: true,
    /**
     * The three variables the app cannot run without (src/lib/env.ts), as
     * placeholders. Reading one that is missing throws by name, which is the
     * point in production and would otherwise fail every test that reaches a
     * client constructor, mocked or not. A test about a missing variable
     * clears it with `vi.stubEnv(name, "")`.
     *
     * `.invalid` never resolves, so a test that forgot to mock its client
     * fails at once instead of waiting on a network call.
     */
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://supabase.invalid",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
    },
    /**
     * Coverage counts the whole of `src`, not just the files a test happened
     * to import. Without an explicit `include`, V8 reports only what was
     * loaded during the run — an untested file is absent from the report
     * rather than scored as zero, so the headline percentage describes the
     * tested corner of the codebase and says nothing about the rest.
     *
     * Thresholds are a ratchet set just under the current numbers: they stop
     * coverage sliding backwards without turning a percentage into the goal.
     * The target is still the list in docs/decisions/testing-strategy.md.
     * Raise these when you clear real ground; never lower them to go green.
     *
     * Last set 2026-12-14 against measured 40.2 / 33.8 / 34.4 / 40.6. They had
     * sat at 19 / 15 / 16 / 19 while coverage doubled, which is a ratchet that
     * had stopped holding anything. CI runs `test:coverage`, so these are
     * enforced there.
     */
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        // Test scaffolding, not shipped code.
        "src/**/__mocks__/**",
        // Type-only modules — no runtime statements to cover.
        "src/types/**",
        "src/**/*.d.ts",
        // Framework-called shells with no logic of their own. `loading` and
        // `not-found` are static markup; `error.tsx` is a one-line handoff to
        // the shared RouteError primitive, which is itself covered.
        "src/app/**/loading.tsx",
        "src/app/**/not-found.tsx",
        "src/app/**/error.tsx",
      ],
      reporter: ["text", "html"],
      thresholds: {
        statements: 39,
        branches: 32,
        functions: 33,
        lines: 39,
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        extends: true,
        // No @vitejs/plugin-react: Vitest's built-in oxc transform already
        // handles the automatic JSX runtime, the plugin only adds Fast Refresh
        // (useless in a test run), and its current release pulls a @babel/core
        // 8 pre-release that conflicts with the rest of the tree.
        test: {
          name: "component",
          environment: "jsdom",
          // The timeout is there to catch a test that hangs, not to time one.
          // A jsdom test that clicks through a dialog takes one to two seconds
          // alone, and two to three times that when the whole suite runs in
          // parallel beside other work on the machine, which put the slowest
          // past Vitest's 5s default and failed them at random. A hang still
          // fails, at 15s.
          testTimeout: 15_000,
          include: ["src/**/*.test.tsx"],
          setupFiles: ["./vitest.setup.ts"],
        },
      },
    ],
  },
});
