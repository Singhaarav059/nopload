import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Third-party files copied in on install (scripts/vendor.mjs).
    "public/vendor/**",
    "public/speech/**/*.min.js",
    "public/speech/**/ort-*.mjs",
    // Other checkouts made while working (git worktrees), each linted on its own.
    ".claude/**",
  ]),
]);

export default eslintConfig;
