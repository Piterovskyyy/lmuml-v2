import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

const backendProxy = { target: "http://127.0.0.1:8080", changeOrigin: false };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    // The scoring test reads the examples shared with the backend.
    fs: { allow: [".", "../backend/src/test/resources"] },
    proxy: {
      "/api/v1/season-updates": { ...backendProxy, ws: true },
      "/api": backendProxy,
    },
  },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: {
    target: "es2022",
    license: { fileName: "licenses/third-party.md" },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react-vendor", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            // Bundle widely shared app modules without pulling in the less common views.
            { name: "shared", test: /[\\/]src[\\/]/, minShareCount: 5 },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    restoreMocks: true,
    // One search may wait 10 seconds (see setup.ts), so a whole test needs more than the default 5.
    testTimeout: 30_000,
  },
});
