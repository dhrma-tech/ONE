import { createServer, defineConfig, loadEnv, type Connect, type Plugin, type ResolvedConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { resolve, join, extname, normalize } from "node:path";
import { existsSync, readFileSync, statSync } from "node:fs";

export const SECTIONS = ["career", "mind", "body", "persona"] as const;

/** Rewrites deep links like /career/library to the right HTML entry (one per installable app). */
function sectionFallback(): Connect.NextHandleFunction {
  return (req, _res, next) => {
    const url = (req.url ?? "/").split("?")[0];
    const accept = String(req.headers.accept ?? "");
    if (req.method === "GET" && accept.includes("text/html") && !/\.[a-z0-9]+$/i.test(url)) {
      const s = SECTIONS.find((x) => url === `/${x}` || url.startsWith(`/${x}/`));
      if (s && !url.startsWith(`/${s}/index.html`)) req.url = `/${s}/index.html`;
    }
    next();
  };
}

const CHESS_DIST = resolve(__dirname, "../../packages/chess/site/dist");
const MIME: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".zip": "application/zip",
  ".py": "text/plain",
  ".txt": "text/plain",
  ".webmanifest": "application/manifest+json",
};

/** Serves the built Bobby chess app at /chess-app/ in dev and preview (run pnpm build:chess once). */
function chessStatic(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = (req.url ?? "").split("?")[0];
    if (!url.startsWith("/chess-app")) return next();
    let rel = decodeURIComponent(url.slice("/chess-app".length)) || "/";
    if (rel.endsWith("/")) rel += "index.html";
    const file = normalize(join(CHESS_DIST, rel));
    if (!file.startsWith(CHESS_DIST) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      return res.end(existsSync(CHESS_DIST) ? "not found" : "Chess app not built. Run: pnpm build:chess");
    }
    res.setHeader("content-type", MIME[extname(file)] ?? "application/octet-stream");
    res.end(readFileSync(file));
  };
}

type Loader = (id: string) => Promise<Record<string, unknown>>;

/**
 * Serves /api/* through the same router the Vercel function uses: always in dev, and in preview
 * only with `--mode localhost` (`pnpm local`: production build + API on localhost). Plain preview
 * (e2e) stays API-less so tests never hit the network.
 */
function devApi(): Plugin {
  const mount = (config: ResolvedConfig, middlewares: Connect.Server, load: Loader) => {
    // Server-only keys from .env.local (Vite exposes only VITE_* to the client). Real env vars win.
    const fileEnv = loadEnv(config.mode, config.envDir || config.root, "");
    for (const [k, v] of Object.entries(fileEnv))
      if (!k.startsWith("VITE_") && process.env[k] === undefined) process.env[k] = v;
    middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith("/api/")) return next();
      try {
        const mod = (await load("/server/node-adapter.ts")) as typeof import("./server/node-adapter");
        await mod.handleNode(req, res);
      } catch (e) {
        res.statusCode = 500;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ error: "dev_api_failed", detail: String(e) }));
      }
    });
  };
  return {
    name: "one-dev-api",
    configureServer(server) {
      server.middlewares.use(chessStatic());
      server.middlewares.use(sectionFallback());
      mount(server.config, server.middlewares, (id) => server.ssrLoadModule(id));
    },
    configurePreviewServer(server) {
      if (server.config.mode === "localhost") {
        // A small SSR-only Vite instance just to load the TypeScript server code.
        let ssr: ReturnType<typeof createServer> | null = null;
        mount(server.config, server.middlewares, async (id) => {
          ssr ??= createServer({
            root: server.config.root,
            configFile: false,
            logLevel: "error",
            appType: "custom",
            server: { middlewareMode: true, hmr: false, ws: false },
            optimizeDeps: { noDiscovery: true, entries: [] },
          });
          return (await ssr).ssrLoadModule(id);
        });
      }
      server.middlewares.use(sectionFallback());
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    devApi(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectRegister: false,
      manifest: false,
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,woff2,svg,png,webmanifest}"],
        globIgnores: [
          "chess-app/**",
          "packs/**",
          "**/icon-512.png",
          "**/icon-maskable-512.png",
          "**/*cyrillic*",
          "**/*greek*",
          "**/*vietnamese*",
        ],
        maximumFileSizeToCacheInBytes: 3_000_000,
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: { alias: { "@": resolve(__dirname, "src") } },
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        career: resolve(__dirname, "career/index.html"),
        mind: resolve(__dirname, "mind/index.html"),
        body: resolve(__dirname, "body/index.html"),
        persona: resolve(__dirname, "persona/index.html"),
      },
    },
  },
});
