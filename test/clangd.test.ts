import { beforeAll, expect, test } from "vite-plus/test";
import { LspClient } from "./lsp-client.js";

const cppSource = `#include <vector>
int main() {
  std::vector<int> values;
  values.push_back(FROM_CONFIG);
  missing;
}
`;

const cSource = `#include <stdio.h>
int main(void) {
  printf("%d", FROM_CONFIG);
  missing;
}
`;

let clangd: LspClient;

beforeAll(async () => {
  expectDistFiles();
  expect(crossOriginIsolated).toBe(true);
  clangd = await LspClient.start({ ".clangd": "CompileFlags:\n  Add: [-DFROM_CONFIG=1]\n" });
});

test("reports diagnostics and completes code in C++", async () => {
  const file = await clangd.open("main.cpp", "cpp", cppSource);
  expect(file.diagnosticCodes).toEqual(["undeclared_var_use"]);
  expect(await file.completeAfter("values.")).toContain("push_back");
});

test("reports diagnostics and completes code in C", async () => {
  const file = await clangd.open("main.c", "c", cSource);
  expect(file.diagnosticCodes).toEqual(["undeclared_var_use"]);
  expect(await file.completeAfter("  prin")).toContain("printf");
});

// Keep this test last, because it stops the clangd that the other tests share.
test("exits with status 0", async () => {
  expect(await clangd.shutdown()).toBe(0);
});

function expectDistFiles() {
  const found = import.meta.glob("../dist/{clangd.js,clangd.wasm,index.js}", { query: "?url" });
  const missing = ["dist/clangd.js", "dist/clangd.wasm", "dist/index.js"].filter(
    (path) => !(`../${path}` in found),
  );
  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(", ")}. Get clangd.js and clangd.wasm from a release or ./build.sh, and run \`vp pack\` for index.js.`,
    );
  }
}
