# clangd-wasm

[clangd](https://clangd.llvm.org/) compiled to WebAssembly for the browser,
with the C and C++ standard library headers built in. Every release is built by
[GitHub Actions](.github/workflows/build.yml) from the versions pinned in
[versions.env](versions.env).

## Install

```sh
npm install clangd-wasm
```

From the first stable release, the version shows the LLVM version:
`<LLVM major>.<LLVM minor>.<LLVM patch × 100 + revision>`. For example,
`23.1.801` is the second release with LLVM 23.1.8. Versions `0.1.x` come before
the first stable release; their LLVM version is in the
[release notes](https://github.com/Hashory/clangd-wasm/releases).

## Download

Each [release](https://github.com/Hashory/clangd-wasm/releases) contains
`clangd.js`, `clangd.wasm`, `SHA256SUMS` and `THIRD_PARTY_NOTICES.txt`. To check
that a file was built by this repository:

```sh
gh attestation verify clangd.wasm --repo Hashory/clangd-wasm
```

## Requirements

- A browser with [JSPI](https://github.com/WebAssembly/js-promise-integration):
  Chrome or Edge 137, Firefox 153, Safari 27, or later. Releases are tested in
  Chromium only.
- A [cross-origin isolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated)
  page, because clangd uses threads.
- A module worker to run it in, with `clangd.js` on the same origin.

## Usage

`createClangd` creates a clangd instance. It speaks the Language Server Protocol
over `stdin` and `stdout`, in `Uint8Array` chunks.

```js
import { createClangd } from "clangd-wasm";

const clangd = await createClangd({
  thisProgram: "/usr/bin/clangd",
  stdinReady, // () => Promise<void> | undefined
  stdin, // () => Uint8Array | null
  stdout, // (chunk: Uint8Array) => void
  printErr, // (line: string) => void, optional
});

clangd.FS.writeFile("/home/web_user/.clangd", "CompileFlags:\n  Add: [-Wall]\n");
clangd.callMain([]);
```

[test/clangd.worker.ts](test/clangd.worker.ts) is a complete example.

- **Input:** when clangd needs input, it calls `stdinReady` and waits for the
  promise it returns. `stdin` then returns one complete LSP message, header and
  body, as one chunk. Do not split a message across chunks or put several
  messages in one chunk. If `stdin` returns `null` at this point, clangd exits.
- **Output:** `stdout` receives chunks that may be kept. Their boundaries do not
  have to match those of LSP messages.
- **`callMain`:** it returns a promise that resolves to the exit status when
  clangd exits. Do not await it before sending messages.
- **Log:** clangd passes each line of its log to `printErr`, which defaults to
  `console.error`.
- **Headers:** the standard library headers are in `/usr/include`, and clang's
  builtin headers, such as `stddef.h`, are in
  `/usr/lib/clang/<LLVM major>/include`. clangd finds both without any
  `-isystem` or `--target` flags. The default target is `wasm32-wasip1`.
- **Memory:** clangd starts with 2 GB and can grow to 4 GB.
- **Vite:** set `worker.format` to `"es"` in the Vite config. The default format
  does not support the top-level `await` used above, so production builds fail.

## Build

```sh
./build.sh
vp install
vp pack
vp test
```

The build needs Linux, git, curl, Python 3, CMake, Ninja and a C++ compiler.
`vp` is [Vite+](https://viteplus.dev/); `vp test` runs the browser test in
Chromium.

To publish a release:

1. For a new LLVM version, update `versions.env` and the packages in
   `third-party/`.
2. Set `version` in `package.json` and merge the change.
3. Push a tag that is `v` plus that version, such as `v0.1.1`. Running the
   workflow by hand with that tag name does the same.
4. When the workflow finishes, approve the npm package with
   `vp pm stage approve <stage-id>` or on npmjs.com. `vp pm stage list` shows
   the ID.

The workflow publishes the GitHub release, then submits the npm package for
approval. If it fails in between, use "Re-run failed jobs" to finish.

## License

The files in this repository are under the [MIT License](LICENSE). The build
script and the stdin patch are based on
[clangd-in-browser](https://github.com/guyutongxue/clangd-in-browser) by
Guyutongxue. The released files also contain code from LLVM, Emscripten and WASI
SDK. Their licenses are in [third-party](third-party) and in the
`THIRD_PARTY_NOTICES.txt` of each release.
