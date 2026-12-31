import { defineConfig, type UserConfig } from "vite-plus";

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
});

export default config;
