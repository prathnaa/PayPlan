import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The backend only accepts http://localhost:5173, so the port must not change.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true }
});
