import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const projectRoot = import.meta.dirname;

// Tamponne sw.js avec un identifiant de version propre a chaque build.
function serviceWorkerBuildId(): Plugin {
  const buildId = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 10) || Date.now().toString(36);
  return {
    name: "hemip-sw-build-id",
    apply: "build",
    writeBundle(options) {
      const file = path.join(options.dir ?? path.resolve(projectRoot, "dist", "public"), "sw.js");
      if (!existsSync(file)) return;
      writeFileSync(file, readFileSync(file, "utf8").replaceAll("__BUILD_ID__", buildId));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorkerBuildId()],
  resolve: {
    alias: {
      "@": path.resolve(projectRoot, "client", "src"),
      "@shared": path.resolve(projectRoot, "shared"),
      "@assets": path.resolve(projectRoot, "assets"),
    },
  },
  envDir: projectRoot,
  root: path.resolve(projectRoot, "client"),
  publicDir: path.resolve(projectRoot, "client", "public"),
  build: {
    outDir: path.resolve(projectRoot, "dist", "public"),
    emptyOutDir: true,
  },
  server: {
    host: true,
    allowedHosts: ["localhost", "127.0.0.1"],
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
