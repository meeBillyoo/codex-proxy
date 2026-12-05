import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

const proxyTarget = process.env.VITE_PROXY_TARGET ?? "http://localhost:8080";

export default defineConfig({
  plugins: [preact()],
  build: {
    outDir: "../public",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      "/v1": proxyTarget,
      "/v1beta": proxyTarget,
      "/auth": proxyTarget,
      "/health": proxyTarget,
      "/debug": proxyTarget,
      "/admin": proxyTarget,
    },
  },
});
