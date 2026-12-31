import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("."),
  base: "./",
  publicDir: here("./public"),
  plugins: [react()],
  resolve: {
    alias: [{ find: /^react-router-dom$/, replacement: here("./router-shim.js") }]
  },
  build: {
    outDir: here("./dist"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000
  }
});
