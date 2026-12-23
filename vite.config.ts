import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import legacy from "@vitejs/plugin-legacy";
import { localCoursePackServer } from "./build/local-course-pack-server";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createProductHandler } from "./services/product-server.mjs";
import {
  addLegacySupportsForSrgbColorMixes,
  downlevelOklchColors,
  downlevelOllBoardScope,
} from "./build/android-legacy-css";

const localCertificate = path.resolve(__dirname, ".cert/octos-learn.pem");
const localCertificateKey = path.resolve(__dirname, ".cert/octos-learn-key.pem");
const appVersion = JSON.parse(
  readFileSync(path.resolve(__dirname, "package.json"), "utf8"),
).version as string;

function appBuildRevision(): string {
  try {
    const git = (...args: string[]) => execFileSync("git", args, {
      cwd: __dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const revision = git("rev-parse", "--short=7", "HEAD");
    const modified = git("status", "--porcelain").length > 0;
    return modified ? `${revision}（本地修改）` : revision;
  } catch {
    // Source archives can be built without Git metadata.
    return "";
  }
}

function androidLegacyColorPlugin(): Plugin {
  return {
    name: "android-legacy-css-colors",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (
          output.type !== "asset"
          || !output.fileName.endsWith(".css")
        ) continue;
        const source = typeof output.source === "string"
          ? output.source
          : Buffer.from(output.source).toString("utf8");
        output.source = downlevelOklchColors(
          addLegacySupportsForSrgbColorMixes(source),
        );
      }
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // Android-mode browser verification must retain MODE=android so all APK
  // compatibility/UI branches execute, while still using a secure origin for
  // microphone, selection capture, and Web Crypto. Only the dev server needs
  // the local certificate; `vite build --mode android` remains portable.
  const useLocalHttps = mode === "local-https"
    || (mode === "android" && command === "serve");
  const useAndroidLegacyBuild = mode === "android";
  const usePackagedAndroidRuntime = mode === "android" && command === "build";
  // Local integration only: exercise an unmerged Runtime without changing the
  // production dependency pin or publishing intermediate commits.
  const localOll = mode === "development" || useLocalHttps
    ? env.OCTOS_LOCAL_OLL_PATH?.trim() : undefined;
  const octosApiTarget =
    env.OCTOS_API_TARGET?.trim() || "http://127.0.0.1:50080";
  if (
    useLocalHttps &&
    (!existsSync(localCertificate) || !existsSync(localCertificateKey))
  ) {
    throw new Error(
      "Local HTTPS certificate is missing. Run `pnpm setup:https` first.",
    );
  }

  return {
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(appVersion),
      "import.meta.env.VITE_BUILD_REVISION": JSON.stringify(appBuildRevision()),
    },
    optimizeDeps: {
      // OLL is pinned to an exact repository revision. Serve its ESM output
      // directly so a browser refresh cannot mix freshly HMR-ed host code with
      // an older node_modules/.vite snapshot of the Runtime.
      exclude: [
        "octos-lesson-language",
        "octos-lesson-language/player",
        "octos-lesson-language/web-runtime",
        "octos-lesson-language/ink-runtime",
      ],
      // OLL's validator uses AJV's CommonJS 2020 entrypoint. Keep that leaf
      // dependency optimized so the directly served OLL modules receive Vite's
      // ESM interop wrapper.
      include: [
        // HTML test fixtures import React directly. Prebundle these entries
        // together so late dependency discovery cannot load two React copies.
        "react", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime",
        "octos-lesson-language > ajv/dist/2020.js",
        "octos-lesson-language > js-draw",
      ],
    },
    base: process.env.BASE_URL || "/",
    plugins: [
      ...(command === "serve" ? [{
        name: "octos-learn-byok",
        configureServer(server) {
          const handle = createProductHandler({ octosBaseUrl: octosApiTarget, registryRoot: env.OCTOS_REGISTRY_ROOT?.trim() || undefined, historyDatabasePath: env.OCTOS_LEARN_HISTORY_DB?.trim() || undefined,
            // On here, as in the page (worksheet-entry.ts); a deployed service needs OCTOS_LEARN_WORKSHEET_PROTOTYPE=true.
            worksheets: true });
          server.httpServer?.once("close", handle.close);
          server.middlewares.use((request, response, next) => {
            void handle(request, response).then(handled => { if (!handled) next(); }).catch(next);
          });
        },
      } satisfies Plugin] : []),
      ...(command === "serve" && env.OCTOS_LOCAL_COURSE_PACK_ROOT?.trim()
        ? [localCoursePackServer(path.resolve(env.OCTOS_LOCAL_COURSE_PACK_ROOT.trim()))]
        : []),
      ...(useAndroidLegacyBuild
        ? [{
            name: "android-downlevel-oll-board-css",
            enforce: "pre" as const,
            transform(code: string, id: string) {
              const cleanId = id.split("?", 1)[0].replaceAll("\\", "/");
              if (!cleanId.endsWith("/web-runtime/styles.css")) return null;
              return { code: downlevelOllBoardScope(code), map: null };
            },
          }]
        : []),
      react(),
      tailwindcss(),
      ...(useAndroidLegacyBuild ? [androidLegacyColorPlugin()] : []),
      ...(useAndroidLegacyBuild
        ? [legacy({
            // Android 8 devices often ship a Chromium 60/61-era WebView and
            // may not have a working system-WebView updater. Those engines
            // receive the SystemJS legacy bundle; newer WebViews keep the
            // faster native-ESM bundle.
            targets: ["Chrome >= 55"],
            modernTargets: ["Chrome >= 64"],
          })]
        : []),
    ],
    worker: { format: "es" },
    resolve: {
      ...(command === "serve" ? { dedupe: ["react", "react-dom"] } : {}),
      alias: {
        "@": path.resolve(__dirname, "./src"),
        ...(usePackagedAndroidRuntime ? {
          "@ricky0123/vad-web": path.resolve(
            __dirname,
            "./build/android-native-runtime-stub.ts",
          ),
          "agora-rtc-sdk-ng": path.resolve(
            __dirname,
            "./build/android-native-runtime-stub.ts",
          ),
        } : {}),
        ...(localOll ? {
          // Preview local Runtime layout changes together with its JavaScript;
          // production builds still use the pinned package and its CSS.
          "octos-lesson-language/web-runtime/styles.css": path.resolve(localOll, "packages/web-runtime/styles.css"),
          "octos-lesson-language/web-runtime": path.resolve(localOll, "dist/packages/web-runtime/src/index.js"),
          "octos-lesson-language/ink-runtime/styles.css": path.resolve(localOll, "packages/ink-runtime/styles.css"),
          "octos-lesson-language/ink-runtime": path.resolve(localOll, "dist/packages/ink-runtime/src/index.js"),
        } : {}),
      },
    },
    server: {
      host: useLocalHttps ? "127.0.0.1" : "localhost",
      port: 5173,
      strictPort: true,
      https: useLocalHttps
        ? {
            cert: readFileSync(localCertificate),
            key: readFileSync(localCertificateKey),
          }
        : undefined,
      proxy: {
        "/api/learn/asr": {
          target: env.OCTOS_VOICE_SERVICE_TARGET?.trim() || "http://127.0.0.1:50081",
          changeOrigin: true,
        },
        "/api/learn/tts": {
          target: env.OCTOS_VOICE_SERVICE_TARGET?.trim() || "http://127.0.0.1:50081",
          changeOrigin: true,
        },
        "/private-asr": {
          target: env.PRIVATE_ASR_PROXY_TARGET?.trim() || "https://asr.pitun.cc",
          changeOrigin: true, ws: true,
          rewrite: (path: string) => path.replace(/^\/private-asr/, ""),
          cookiePathRewrite: "/private-asr/",
          configure: (proxy) => {
            const rewriteOrigin = (proxyReq: import("node:http").ClientRequest, req: import("node:http").IncomingMessage) => {
              const origin = req.headers.origin;
              if (!origin) return;
              try {
                if (new URL(origin).host === req.headers.host) {
                  proxyReq.setHeader("Origin", new URL(env.PRIVATE_ASR_PROXY_TARGET?.trim() || "https://asr.pitun.cc").origin);
                }
              } catch { /* Invalid origins remain subject to upstream validation. */ }
            };
            proxy.on("proxyReq", rewriteOrigin);
            proxy.on("proxyReqWs", rewriteOrigin);
          },
        },
        // CoursePack publication is served by public Nginx, not octos serve.
        // An explicit local publication uses the middleware above instead.
        ...(!env.OCTOS_LOCAL_COURSE_PACK_ROOT?.trim() ? {
          "^/api/learn/course-packs(?:/|$|\\?)": {
            target: "https://learn.pitun.cc",
            changeOrigin: true,
            configure: (proxy: Parameters<NonNullable<import("vite").ProxyOptions["configure"]>>[0]) => {
              proxy.on("proxyReq", (proxyReq) => {
                // Public static content must not receive local account credentials.
                proxyReq.removeHeader("authorization");
                proxyReq.removeHeader("cookie");
                proxyReq.removeHeader("origin");
                proxyReq.removeHeader("referer");
              });
            },
          },
        } : {}),
        "/api": {
          target: octosApiTarget,
          changeOrigin: true,
          ws: true,
          configure: (proxy) => {
            proxy.on("proxyReqWs", (proxyReq) => {
              proxyReq.removeHeader("origin");
            });
          },
        },
      },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      ...(useAndroidLegacyBuild
        ? {
            target: "chrome64",
            cssTarget: "chrome61",
          }
        : {}),
    },
  };
});
