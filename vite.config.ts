/// <reference types="vitest/config" />
import { defineConfig } from "vite";

// base "./" = relative asset URLs, so the same build works on GitHub Pages
// (served under /Zip-Code-Zero/) and as plain static files on a NAS.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022", sourcemap: true, chunkSizeWarningLimit: 1500,
    // lineup.html = character lineup for art review (milestone G)
    rollupOptions: { input: { main: "index.html", lineup: "lineup.html" } },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
