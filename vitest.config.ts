import { defineConfig } from "vitest/config";
import path from "path";

const templateRoot = path.resolve(import.meta.dirname);

export default defineConfig(({ mode }) => ({
  root: templateRoot,
  resolve: {
    alias: {
      "@": path.resolve(templateRoot, "client", "src"),
      "@shared": path.resolve(templateRoot, "shared"),
      "@assets": path.resolve(templateRoot, "attached_assets"),
    },
  },
  test: {
    environment: "node",
    // Os testes de integração dividem o mesmo banco e um deles abre outro ano letivo
    fileParallelism: mode !== "integration",
    include: mode === "integration" ? ["integration/*.test.ts"] : ["server/**/*.test.ts", "server/**/*.spec.ts"],
  },
}));
