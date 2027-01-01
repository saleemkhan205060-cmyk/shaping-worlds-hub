import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, "..");

// Capacitor-specific Vite config: builds a static SPA for the mobile app wrapper.
// Run from project root:  npx vite build --config capacitor/vite.config.ts
export default defineConfig({
  root: __dirname,
  // Tells the shared root route to skip the <html>/<body> document shell: this
  // bundle mounts into an existing document (capacitor/index.html).
  define: {
    "import.meta.env.VITE_NATIVE_SHELL": JSON.stringify("1"),
  },

  envDir: projectRoot,
  publicDir: resolve(projectRoot, "public"),
  build: {
    outDir: resolve(projectRoot, "dist-capacitor"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "index.html"),
    },
  },
  plugins: [
  tanstackRouter({
    routesDirectory: resolve(projectRoot, "src/routes"),
    generatedRouteTree: resolve(projectRoot, "src/routeTree.gen.ts"),
  }),
  tailwindcss(),
  tsconfigPaths({
    projects: [resolve(projectRoot, "tsconfig.json")],
    ignoreConfigErrors: true,
  }),
  react(),
],
  resolve: {
    alias: [
      // Shim server-only modules that would otherwise pull TanStack Start's
      // server pipeline (and the "#tanstack-router-entry" specifier) into the
      // Capacitor SPA bundle.
      { find: /^@tanstack\/react-start\/server$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /^@tanstack\/react-start-server$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /^@tanstack\/start-server-core$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /^@tanstack\/start-storage-context$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /.*\/routes\/sitemap\[\.\]xml$/, replacement: resolve(__dirname, "route-shim-sitemap.ts") },
      { find: /.*\/routes\/\[\.\]well-known\.assetlinks\[\.\]json$/, replacement: resolve(__dirname, "route-shim-assetlinks.ts") },
      { find: /.*\/routes\/lovable\/email\/auth\/preview$/, replacement: resolve(__dirname, "route-shim-email-preview.ts") },
      { find: /.*\/routes\/lovable\/email\/auth\/webhook$/, replacement: resolve(__dirname, "route-shim-email-webhook.ts") },
      { find: /.*\/routes\/lovable\/email\/queue\/process$/, replacement: resolve(__dirname, "route-shim-email-queue.ts") },
      { find: /.*\/integrations\/supabase\/auth-middleware$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /.*\/integrations\/supabase\/client\.server$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /.*\/lib\/moderation-core\.server$/, replacement: resolve(__dirname, "empty-shim.ts") },
      // These modules are used only by server handlers/workers. Their Node crypto
      // dependencies must never enter the browser bundle.
      { find: /(?:^|\/)play-token-key\.server(?:\.ts)?$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /(?:^|\/)vip-coins-consume-worker(?:\.ts)?$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: /(?:^|\/)google-play-rtdn(?:\.ts)?$/, replacement: resolve(__dirname, "empty-shim.ts") },
      { find: "@", replacement: resolve(projectRoot, "src") },
    ],
  },
});
