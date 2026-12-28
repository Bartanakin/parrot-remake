import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  // Cloudflare's automatic deploy (WORKERS_CI) puts the result online by itself. Without the client ID nobody could sign in.
  if (command === "build" && process.env.WORKERS_CI && !loadEnv(mode, ".").VITE_GOOGLE_CLIENT_ID)
    throw new Error("VITE_GOOGLE_CLIENT_ID is missing. Add it in Cloudflare: Workers → parrot → Settings → Build → Variables and secrets.");
  return {
    root: "src/app",
    envDir: "../..",
    base: "./",
    build: { outDir: "../../dist/app", emptyOutDir: true },
    server: { port: 5173, host: "127.0.0.1" },
  };
});
