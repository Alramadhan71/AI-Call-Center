import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Keep fonts as files: the security policy does not allow data: fonts.
  build: { assetsInlineLimit: 0 },
  server: {
    host: "127.0.0.1",
    port: 5174,
    allowedHosts: ["localhost", "127.0.0.1"],
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.API_PORT || 8787}`,
        ws: true,
      },
    },
    fs: {
      strict: false,
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 5174,
    allowedHosts: ["localhost", "127.0.0.1"],
  },
});
