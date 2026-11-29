import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: {
    // GĐ6 (ADR-0025): tach chunk — main chunk vuot 500 kB (652 kB) vi
    // gom ca lightweight-charts + React + Tauri. Tach vendor thanh
    // chunk rieng de moi chunk duoi nguong canh bao cua Vite.
    // Luu y: @goldpulse/* la package workspace (symlink trong
    // node_modules) nen giu lai chunk chinh, khong dua vao vendor.
    rollupOptions: {
      output: {
        manualChunks(id: string): string | undefined {
          if (id.includes("node_modules/lightweight-charts")) return "charts";
          if (
            id.includes("node_modules/react-dom") ||
            id.includes("node_modules/react/") ||
            id.includes("node_modules/scheduler")
          ) {
            return "vendor-react";
          }
          if (id.includes("node_modules/@tauri-apps")) return "vendor-tauri";
          if (id.includes("node_modules/@goldpulse")) return undefined;
          if (id.includes("node_modules")) return "vendor";
          return undefined;
        },
      },
    },
  },
});
