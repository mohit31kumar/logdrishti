import { defineConfig } from "vitest/config";

// Unit tests are always executed from the current workspace's TypeScript source.
// The compiled server/shared test files in dist are not a second set of tests.
export default defineConfig({
  root: process.cwd(),
  test: {
    include: ["src/**/*.{test,spec}.?(c|m)[jt]s?(x)"],
  },
});
