# clangd-wasm

[clangd](https://clangd.llvm.org/) compiled to WebAssembly for the browser,
with the C and C++ standard library headers built in. Every release is built by
[GitHub Actions](.github/workflows/build.yml) from the versions pinned in
[versions.env](versions.env).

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
over `stdin` and `stdout`, one byte at a time.

```js
import { createClangd } from "clangd-wasm";

const clangd = await createClangd({
  thisProgram: "/usr/bin/clangd",
  stdinReady, // () => Promise<void> | undefined
  stdin, // () => number | null
  stdout, // (byte: number) => void
  printErr, // (line: string) => void, optional
});

clangd.FS.writeFile("/home/web_user/.clangd", "CompileFlags:\n  Add: [-Wall]\n");
clangd.callMain([]);
```

[test/clangd.worker.ts](test/clangd.worker.ts) is a complete example.

- **Input:** clangd calls `stdinReady` before every read and waits for the
  promise it returns. `stdin` then returns bytes until it returns `null`. End
  each header line, the blank line and the message body with its own `null`;
  sending them as one chunk makes clangd wait for input it already has.
- **`callMain`:** it returns a promise that resolves to the exit status when
  clangd exits. Do not await it before sending messages.
- **Log:** clangd passes each line of its log to `printErr`, which defaults to
  `console.error`.
- **Headers:** they are in `/usr/include`, and clangd finds them without any
  `-isystem` or `--target` flags. The default target is `wasm32-wasip1`.
- **Memory:** clangd starts with 2 GB and can grow to 4 GB.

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

To publish a release, update `versions.env` and the packages in `third-party/`,
then push a tag named after the LLVM version, such as `v23.1.8`, or `v23.1.8-2`
for a rebuild. Running the workflow by hand with a tag name does the same.

## License

The files in this repository are under the [MIT License](LICENSE). The build
script and the stdin patch are based on
[clangd-in-browser](https://github.com/guyutongxue/clangd-in-browser) by
Guyutongxue. The released files also contain code from LLVM, Emscripten and WASI
SDK. Their licenses are in [third-party](third-party) and in the
`THIRD_PARTY_NOTICES.txt` of each release.
