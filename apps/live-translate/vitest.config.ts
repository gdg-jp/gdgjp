import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const designSystemNodeModules = (pkg: string) =>
  fileURLToPath(new URL(`../../packages/design-system/node_modules/${pkg}`, import.meta.url));

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: [
      { find: /^react$/, replacement: designSystemNodeModules("react") },
      { find: /^react\/(.+)$/, replacement: `${designSystemNodeModules("react")}/$1` },
      { find: /^react-dom$/, replacement: designSystemNodeModules("react-dom") },
      { find: /^react-dom\/(.+)$/, replacement: `${designSystemNodeModules("react-dom")}/$1` },
    ],
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["app/**/*.{test,spec}.ts", "workers/**/*.{test,spec}.ts", "tests/**/*.test.ts"],
          exclude: ["node_modules", "build", ".react-router", "e2e"],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "happy-dom",
          include: ["app/**/*.{test,spec}.tsx", "tests/**/*.test.tsx"],
          exclude: ["node_modules", "build", ".react-router", "e2e"],
          execArgv: ["--no-experimental-webstorage"],
        },
      },
    ],
  },
});
