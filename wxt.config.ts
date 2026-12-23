import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import process from "node:process"
import ViteYaml from "@modyfi/vite-plugin-yaml"
import { defineConfig } from "wxt"
import { z } from "zod"
import {
  createExtensionClientEnvSchema,
  isLocalPackagesEnabled,
  resolveExtensionEnv,
} from "./src/env/shared"

const WXT_API_KEY_PATTERN = /^WXT_.*API_KEY/
const ORT_JSEP_WASM = "ort-wasm-simd-threaded.jsep.wasm"
const ALLOWED_BUNDLED_API_KEYS = new Set<string>()
const useLocalPackages = isLocalPackagesEnabled(process.env)
const shouldSkipEnvValidation = process.env.WXT_SKIP_ENV_VALIDATION === "true"
const useDevIcon = process.env.WXT_DEV_ICON === "true"
// dev 浏览器固定用户数据目录：放在仓库外，避免 WXT 生成目录重建时被清掉
const devBrowserProfile = path.resolve(homedir(), ".meowtabby-edge-dev-profile")
// Root of the read-frog monorepo whose source is aliased in when developing
// with local packages. Defaults to the sibling checkout; override with
// WXT_MONOREPO_PATH to point at a git worktree (relative or absolute).
const monorepoRoot = process.env.WXT_MONOREPO_PATH
  ? path.resolve(process.env.WXT_MONOREPO_PATH)
  : path.resolve(__dirname, "../read-frog-monorepo")

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: "src",
  imports: false,
  modules: ["@wxt-dev/module-react", "@wxt-dev/i18n/module"],
  manifestVersion: 3,
  // WXT top level alias - will be automatically synced to tsconfig.json paths and Vite alias
  alias: useLocalPackages
    ? {
        "@read-frog/definitions": path.resolve(monorepoRoot, "packages/definitions/src"),
        "@read-frog/api-contract": path.resolve(monorepoRoot, "packages/api-contract/src"),
      }
    : {},
  manifest: ({ mode, browser }) => ({
    name: "__MSG_extName__",
    description: "__MSG_extDescription__",
    default_locale: "en",
    // Fixed extension ID for development
    ...(mode === "development" &&
      (browser === "chrome" || browser === "edge") && {
        key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAw2KhiXO2vySZtPu5pNSbyKhYavh8Be7gXmCZt8aJf6tQ/L3JK0qzL+3JSc/o20td3Jw+B2Dcw+EI93NAZr24xKnTNXQiJpuIuHb8xLXD0Ra/HrTVi4TJIhPdESogoG4uL6CD/F3TxfZJ2trX4Bt9cdAw1RGGeU+xU0g+YFfEka4ZUCpFAmTEw9H3/DU+nCp8yGaJWyiVgCTcFe38GZKEPt0iMJkTw956wz/iiafLx0pNG/RaztG9cAPoQOD2+SMFaeQ+b/G4OG17TYhzb09AhNBl6zSJ3jTKHSwuedCFwCce8Q/EchJfQZv71mjAE97bzwvkDYPCLj31Z5FE8HntMwIDAQAB",
      }),
    permissions: [
      "storage",
      "tabs",
      "alarms",
      "cookies",
      "contextMenus",
      "scripting",
      "webNavigation",
      ...(browser !== "firefox" ? ["offscreen", "sidePanel"] : []),
    ],
    host_permissions: [
      "*://*/*", // Required for scripting.executeScript in any frame
    ],
    // Allow images/SVGs referenced by content-script UI <img> tags to be loaded from
    // moz-extension:// URLs on regular pages. Firefox enforces this more strictly.
    web_accessible_resources: [
      {
        resources: ["assets/*.png", "assets/*.svg", "assets/*.webp"],
        matches: ["*://*/*", "file:///*"],
      },
    ],
    // PDF 翻译（onnxruntime-web）需要 wasm：MV3 默认 CSP 为 script-src 'self'，
    // 加 'wasm-unsafe-eval' 放行 WebAssembly 编译（Chrome 商店允许该指令）。
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    },
    // Firefox-specific settings for MV3
    ...(browser === "firefox" && {
      // Override default CSP to exclude `upgrade-insecure-requests` (Firefox MV3 default),
      // which would upgrade custom provider HTTP URLs (e.g. LAN) to HTTPS.
      content_security_policy: {
        extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
      },
      browser_specific_settings: {
        gecko: {
          id: "{bd311a81-4530-4fcc-9178-74006155461b}",
          strict_min_version: "112.0",
          data_collection_permissions: {
            required: ["none"],
            optional: ["technicalAndInteraction"],
          },
        },
      },
    }),
  }),
  zip: {
    ...(process.env.WXT_STORE_RELEASE === "true" && {
      artifactTemplate: "{{name}}-{{packageVersion}}-{{browser}}-store.zip",
    }),
    includeSources: [
      "src/**/*",
      "public/**/*",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "wxt.config.ts",
      "tsconfig.json",
      "postcss.config.cjs",
      "README.md",
      "LICENSE",
      "PRIVACY.md",
    ],
    excludeSources: ["**/.env*", "**/*.onnx", "src/assets/icons/TabbyMeow_logo原始版本制作/**"],
  },
  hooks: {
    "build:publicAssets": (_wxt, files) => {
      // 只替换本次构建的默认图标，保留翻译开启时的彩色图标。
      if (useDevIcon) {
        for (const file of files) {
          if ("absoluteSrc" in file && /^icon\/(16|32|48|96|128)\.png$/.test(file.relativeDest)) {
            file.absoluteSrc = path.resolve(
              __dirname,
              "assets/dev-icons",
              path.basename(file.relativeDest),
            )
          }
        }
      }
      // 模型直接进入本次输出，不写 public，防止带模型/验证构建污染默认正式构建。
      for (let i = files.length - 1; i >= 0; i--)
        if (files[i]!.relativeDest.endsWith(".onnx")) files.splice(i, 1)
      if (process.env.WXT_BUNDLE_MODEL !== "true") return
      const model = process.env.WXT_MODEL_PATH
        ? path.resolve(process.env.WXT_MODEL_PATH)
        : path.resolve(__dirname, "model-store/doclayout_yolo.onnx")
      if (!existsSync(model))
        throw new Error(
          "WXT_BUNDLE_MODEL=true，但未找到模型。请放入 model-store/doclayout_yolo.onnx，或设置 WXT_MODEL_PATH。",
        )
      files.push({ absoluteSrc: model, relativeDest: "doclayout_yolo.onnx" })
    },
    "vite:build:extendConfig": (entrypoints, viteConfig) => {
      const includesPdfTranslator = entrypoints.some(
        (entrypoint) => entrypoint.name === "pdf-translate",
      )
      const entrypoint = entrypoints.length === 1 ? entrypoints[0] : undefined
      const contentScript = entrypoint?.type === "content-script" ? entrypoint : undefined
      if (!includesPdfTranslator && !contentScript) return

      const output = viteConfig.build?.rollupOptions?.output
      if (!output) return

      for (const outputOptions of Array.isArray(output) ? output : [output]) {
        outputOptions.assetFileNames = (assetInfo) => {
          if (includesPdfTranslator && assetInfo.names.includes(ORT_JSEP_WASM)) {
            const publicWasm = readFileSync(path.resolve(__dirname, "public", ORT_JSEP_WASM))
            if (typeof assetInfo.source === "string" || !publicWasm.equals(assetInfo.source)) {
              throw new Error(`ONNX Runtime 的 ${ORT_JSEP_WASM} 与 public 中的版本不一致`)
            }
            // 让打包生成的备用 URL 和 wasmPaths 使用同一个根目录文件。
            return ORT_JSEP_WASM
          }
          if (contentScript && assetInfo.names.some((name) => name.endsWith(".css")))
            return `content-scripts/${contentScript.name}.[ext]`
          return "assets/[name]-[hash].[ext]"
        }
      }
    },
  },
  dev: {
    server: {
      // Prefer 3333 over WXT's default 3000 while still allowing WXT to pick
      // another open port when 3333 is already taken.
      port: 3333,
      strictPort: false,
    },
  },
  webExt: {
    // 两项必须同时设置：未开启保留改动时，web-ext 只会把该目录复制到临时副本
    chromiumProfile: devBrowserProfile,
    keepProfileChanges: true,
  },
  vite: (configEnv) => ({
    // 注入到前端代码的编译时常量：model-runner.ts 用它决定是读本地打包模型还是远程下载
    define: {
      "import.meta.env.WXT_BUNDLE_MODEL": JSON.stringify(process.env.WXT_BUNDLE_MODEL === "true"),
    },
    resolve: {
      // CodeMirror breaks with "Unrecognized extension value in extension set"
      // if the bundle contains more than one copy of these packages (#1782).
      dedupe: [
        "@codemirror/state",
        "@codemirror/view",
        "@codemirror/language",
        "@codemirror/lint",
        "@codemirror/autocomplete",
        "@codemirror/search",
        "@codemirror/commands",
        "@lezer/common",
      ],
    },
    plugins: [
      ...(useDevIcon
        ? [
            {
              name: "meowtabby-dev-icon",
              enforce: "pre" as const,
              resolveId(id: string) {
                const original = path.resolve(__dirname, "src/assets/icons/meowtabby.png")
                if (id.split("?")[0] === original) {
                  return id.replace(
                    original,
                    path.resolve(__dirname, "src/assets/icons/meowtabby-dev.png"),
                  )
                }
                return null
              },
            },
          ]
        : []),
      // Lets the runtime i18next facade (src/utils/i18n) `import` the `src/locales/*.yml`
      // files as JS objects so i18next can bundle them for runtime language switching.
      //
      // This does NOT replace `@wxt-dev/i18n/module` (still registered in `modules` above).
      // That module reads the same .yml files via its own fs-based mechanism — a separate
      // path from this Vite `import` — and is kept ONLY for two build-time jobs it still owns:
      //   1. Emitting `_locales/*/messages.json`, which the browser uses to localize the
      //      manifest `__MSG_extName__` / `__MSG_extDescription__` below. That is chosen by
      //      the browser UI language at load time and is NOT runtime-switchable (platform
      //      constraint), so it stays with @wxt-dev/i18n.
      //   2. Generating the `#i18n` key types (.wxt/i18n/structure.d.ts) that the facade
      //      reuses for autocomplete/type-checking at every `i18n.t('key')` call site.
      // Runtime UI string lookup itself no longer goes through @wxt-dev/i18n.
      ViteYaml(),
      ...(configEnv.mode === "production"
        ? [
            {
              name: "check-api-key-env",
              buildStart() {
                z.object(
                  createExtensionClientEnvSchema(
                    configEnv.mode === "production",
                    shouldSkipEnvValidation,
                  ),
                ).parse(resolveExtensionEnv(process.env))

                const apiKeyVars = Object.keys(process.env)
                  .filter((key) => WXT_API_KEY_PATTERN.test(key))
                  .filter((key) => !ALLOWED_BUNDLED_API_KEYS.has(key))

                if (apiKeyVars.length > 0) {
                  throw new Error(
                    `\n\nFound WXT_*_API_KEY environment variables that may be bundled:\n` +
                      `${apiKeyVars.map((k) => `   - ${k}`).join("\n")}\n\n` +
                      `Please unset these variables before building for production.\n`,
                  )
                }
              },
            },
          ]
        : []),
    ],
  }),
})
