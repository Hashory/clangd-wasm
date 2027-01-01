// Types for clangd.js, which build.sh generates in dist/.

import type { Clangd, ClangdFileSystem, ClangdOptions } from "./index.js";

interface Stream {
  readonly fd: number;
}

interface DeviceOperations {
  read?(stream: Stream, buffer: ArrayBufferView, offset: number, length: number): number;
  write?(stream: Stream, buffer: ArrayBufferView, offset: number, length: number): number;
}

/** The parts of Emscripten's `FS` that this package uses. */
export interface EmscriptenFileSystem extends ClangdFileSystem {
  makedev(major: number, minor: number): number;
  registerDevice(device: number, operations: DeviceOperations): void;
  mkdev(path: string, device: number): void;
  unlink(path: string): void;
  getStream(fd: number): Stream;
  open(path: string, flags: string): Stream;
  close(stream: Stream): void;
}

export default function createModule(
  options: Omit<ClangdOptions, "stdin" | "stdout">,
): Promise<Clangd & { readonly FS: EmscriptenFileSystem }>;
