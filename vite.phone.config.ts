import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const server = at("./phone/no-server.ts");

/** Puts the script and styles inside the page, so the demo is one file that opens anywhere. */
const oneFile: Plugin = {
  name: "one-file",
  enforce: "post",
  generateBundle: {
    order: "post",
    handler(_options, bundle) {
      const page = bundle["index.html"];
      if (page?.type !== "asset") return;
      let html = String(page.source);
      for (const [name, file] of Object.entries(bundle)) {
        if (file === page) continue;
        if (file.type === "chunk")
          html = html
            .replace(/<script type="module"[^>]*><\/script>/, "")
            .replace("</body>", () => {
              const code = file.code
                .replaceAll("</script", "<\\/script")
                .replaceAll("<!--", "\\x3c!--");
              return `<script type="module">${code}</script></body>`;
            });
        else if (name.endsWith(".css"))
          html = html
            .replace(/<link rel="stylesheet"[^>]*>/, "")
            .replace("</head>", () => `<style>${String(file.source)}</style></head>`);
        delete bundle[name];
      }
      // A page shown inside another one may not get storage, and then even asking for it fails.
      const storage = `try { localStorage } catch { const m = new Map();
        Object.defineProperty(window, "localStorage", { value: { getItem: (k) => m.get(k) ?? null,
          setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) } }); }`;
      page.source = html.replace("<head>", () => `<head><script>${storage}</script>`);
    },
  },
};

/** Builds the app as plain files, for the Android app (default) or the demo (VITE_DEMO=1). */
const demo = process.env["VITE_DEMO"] === "1";
export default defineConfig({
  root: at("./phone"),
  publicDir: demo ? false : at("./public"),
  base: demo ? "./" : "/",
  define: {
    "import.meta.env.VITE_PHONE": JSON.stringify("1"),
    "import.meta.env.VITE_DEMO": JSON.stringify(demo ? "1" : ""),
  },
  assetsInclude: ["**/*.bin"],
  // The clothes finder's worker loads its parts on demand, which needs module format.
  worker: { format: "es" },
  plugins: [
    // Each screen becomes a file of its own, so that the app opens without reading all of them.
    !demo &&
      tanstackRouter({
        autoCodeSplitting: true,
        routesDirectory: at("./src/routes"),
        // It always writes its own list of screens. The website's list stays as it is.
        generatedRouteTree: at("./node_modules/.cache/phone-routes.gen.ts"),
      }),
    react(),
    tailwindcss(),
    demo && oneFile,
  ],
  resolve: {
    alias: [
      // The clothes finder needs downloads that the demo page can't make. One piece at a time does not.
      ...(demo
        ? [
            { find: /^@\/lib\/garment-finder$/, replacement: at("./phone/demo/no-finder.ts") },
            { find: /^@\/lib\/face-reader$/, replacement: at("./phone/demo/no-finder.ts") },
          ]
        : []),
      { find: /^@tanstack\/react-start(\/server)?$/, replacement: server },
      { find: /^@\//, replacement: `${at("./src")}/` },
    ],
    dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-query"],
  },
  build: {
    outDir: at(demo ? "./dist-demo" : "./dist-phone"),
    emptyOutDir: true,
    target: "chrome90",
    assetsInlineLimit: demo ? 1e8 : 0,
    cssCodeSplit: !demo,
    ...(demo ? { modulePreload: false as const } : {}),
    rolldownOptions: demo ? { output: { codeSplitting: false } } : {},
    chunkSizeWarningLimit: 2000,
  },
});
