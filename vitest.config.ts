import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    env: {
      DATABASE_URL: "postgresql://cargoking:cargoking@127.0.0.1:5432/cargoking",
      SESSION_SECRET: "test-secret-please-change",
    },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
});
