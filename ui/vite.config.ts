/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base './' and relative `api/` requests keep the bundle working under any ingress prefix.
const engine = process.env.ENTELIA_URL || "http://127.0.0.1:8765";

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { proxy: { "/api": { target: engine, changeOrigin: true } } },
  // One bundle for a local app: no code splitting, so the size warning starts higher.
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 800 },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
});
