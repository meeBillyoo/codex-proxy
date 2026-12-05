import { defineConfig } from "vitest/config";
import { resolve } from "path";

const repoRoot = resolve(import.meta.dirname, "..", "..");

export default defineConfig({
  resolve: {
    alias: {
      "@src": resolve(repoRoot, "src"),
    },
  },
  test: {
    root: repoRoot,
    include: ["tests/real/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,
    pool: "forks",
    maxWorkers: 1,
  },
});
