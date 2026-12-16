/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The host (entelia_local.web, or the test host) serves the bundle, /config.json and /v1 on one origin.
const host = process.env.ENTELIA_HOST_URL || "http://127.0.0.1:8090";

export default defineConfig({
  base: "/",
  plugins: [react()],
  server: { proxy: { "/v1": host, "/local": host, "/config.json": host } },
  // Nothing inlined: a strict Content-Security-Policy allows neither inline scripts nor data: assets.
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0, modulePreload: { polyfill: false }, chunkSizeWarningLimit: 900 },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
});
