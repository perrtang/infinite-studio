import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [react(), {
    name: "studio-legacy-drive-bridge",
    apply: "build",
    generateBundle(_, bundle) {
      // The published legacy entry re-exports this path. Resolve it from the
      // build, never guess a new hash or execute a second application shell.
      const drive = Object.values(bundle).find(item => item.type === "chunk"
        && item.facadeModuleId?.endsWith("/drive-storage.js"));
      if (!drive || drive.imports.some(name => /^assets\/(main|index)-/.test(name))) {
        this.error("The standalone Drive compatibility module is missing or depends on the workspace.");
      }
      const legacy = "assets/drive-storage-HF2I7cHO.js";
      if (!bundle[legacy]) this.emitFile({
        type: "asset",
        fileName: legacy,
        source: `export * from "./${drive.fileName.slice("assets/".length)}";\n`,
      });
    },
  }],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith("/drive-share.js")) return "drive-share";
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("mammoth")) return "word-import";
          if (id.includes("lucide-react")) return "icons";
          if (id.includes("@firebase/firestore")) return "firebase-firestore";
          if (id.includes("@firebase/auth")) return "firebase-auth";
          if (id.includes("@firebase")) return "firebase-core";
          if (id.includes("react") || id.includes("scheduler")) return "react";
          if (id.includes("opencc-js")) return "opencc";
          if (id.includes("yjs") || id.includes("lib0")) return "collaboration-engine";
          return "vendor";
        },
      },
    },
  },
});
