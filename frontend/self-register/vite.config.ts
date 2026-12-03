import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "self-register",
  publicDir: "../public",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5174,
    fs: { allow: [".."] },
    proxy: {
      "/guest/v1": {
        target: "http://127.0.0.1:3003",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "../dist-self-register",
    emptyOutDir: true,
  },
});
