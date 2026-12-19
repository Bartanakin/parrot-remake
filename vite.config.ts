import { defineConfig } from "vite";

export default defineConfig({
  root: "src/app",
  envDir: "../..",
  base: "./",
  build: { outDir: "../../dist/app", emptyOutDir: true },
  server: { port: 5173, host: "127.0.0.1" },
});
