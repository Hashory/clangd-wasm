import { defineConfig, type UserConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

const config: UserConfig = defineConfig({
  pack: {
    platform: "browser",
    dts: true,
    exports: true,
    // build.sh also writes to dist/.
    clean: false,
    deps: {
      // clangd.js finds clangd.wasm and its thread workers relative to its own URL.
      neverBundle: ["./clangd.js"],
    },
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  server: {
    // clangd uses threads, which need a cross-origin isolated page.
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: "chromium" }],
    },
  },
});

export default config;
