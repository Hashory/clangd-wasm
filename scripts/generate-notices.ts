import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import rootPackage from "../package.json" with { type: "json" };

interface LicensePackage {
  name: string;
  version: string;
  homepage: string;
  license: string;
}

const root = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8");

const { LLVM_VERSION, EMSDK_VERSION, WASI_SDK_VERSION } = parseEnv(read("versions.env"));
const pinnedVersions: Record<string, string> = {
  llvm: `${LLVM_VERSION}`,
  "llvm-regex": `${LLVM_VERSION}`,
  "clang-tidy-cert": `${LLVM_VERSION}`,
  emscripten: `${EMSDK_VERSION}`,
  "wasi-sdk": `${WASI_SDK_VERSION}.0`,
  "wasi-libc": `${WASI_SDK_VERSION}.0`,
};

const separator = "-".repeat(80);
const sections = readdirSync(new URL("third-party/", root))
  .sort()
  .map((directory) => {
    const path = `third-party/${directory}/`;
    const component = JSON.parse(read(`${path}package.json`)) as LicensePackage;
    const { name, version, homepage, license } = component;

    if (!(name in rootPackage.devDependencies) || !rootPackage.bundleDependencies.includes(name)) {
      throw new Error(`${name} must be in devDependencies and bundleDependencies`);
    }
    const pinnedVersion = pinnedVersions[directory] ?? version;
    if (version !== pinnedVersion) {
      throw new Error(`${name} is ${version}, but versions.env needs ${pinnedVersion}`);
    }

    const texts = readdirSync(new URL(path, root))
      .filter((file) => file !== "package.json")
      .sort()
      .map((file) => `File: ${file}\n\n${read(path + file).trimEnd()}\n`);
    return [
      separator,
      `${name} ${version}`,
      `License: ${license}`,
      `Homepage: ${homepage}`,
      texts.join("\n"),
    ].join("\n");
  });

const header = `Third-Party Notices for clangd-wasm
===================================

clangd.js and clangd.wasm contain code or headers from the projects below.
LLVM's copies of ConvertUTF and Henry Spencer's regex library are modified
versions of the originals.

The build script and the stdin patch are derived from clangd-in-browser
(https://github.com/guyutongxue/clangd-in-browser), whose copyright notice is
in LICENSE.
`;

writeFileSync(new URL("THIRD_PARTY_NOTICES.txt", root), [header, ...sections].join("\n"));
