import createModule from "./clangd.js";
import { createStdinReader, replaceStdio } from "./stdio.js";

/** Options for {@link createClangd}. */
export interface ClangdOptions {
  /** Path that clangd sees as its own executable, such as `/usr/bin/clangd`. */
  thisProgram?: string;

  /**
   * Returns the URL of a file that clangd loads, such as `clangd.wasm`.
   * Defaults to the directory that contains `clangd.js`.
   */
  locateFile?: (path: string, scriptDirectory: string) => string;

  /**
   * Called when clangd needs input and has read all of the previous chunk.
   * clangd waits for the returned promise, or calls `stdin` at once when it
   * returns `undefined`.
   */
  stdinReady: () => Promise<void> | undefined;

  /**
   * Returns the next chunk, or `null` when no input is available.
   *
   * Each chunk must be one complete LSP message: the header, the blank line and
   * the body. Do not split a message across chunks or put several messages in
   * one chunk; clangd may then wait for input it already has, or misread the
   * message. To send several messages, return them from separate calls.
   *
   * clangd reads the chunk after this function returns, so do not modify or
   * transfer it. `null` after `stdinReady` means the end of the input, and
   * clangd exits.
   */
  stdin: () => Uint8Array | null;

  /**
   * Receives the next chunk of output. The chunk is a copy that the caller may
   * keep. Its boundaries do not have to match those of LSP messages.
   */
  stdout: (chunk: Uint8Array) => void;

  /** Receives each line of clangd's log. Defaults to `console.error`. */
  printErr?: (line: string) => void;
}

/** The part of the Emscripten file system API that clangd-wasm supports. */
export interface ClangdFileSystem {
  /** Writes a file, replacing any existing content. */
  writeFile(path: string, data: string | Uint8Array): void;
}

/** A clangd instance. */
export interface Clangd {
  /** The in-memory file system that clangd reads from. */
  readonly FS: ClangdFileSystem;

  /**
   * Starts clangd with the given command-line arguments.
   *
   * @returns The exit status, once clangd exits. Do not await it before sending
   * messages.
   */
  callMain(args?: string[]): Promise<number>;
}

/**
 * Loads clangd without starting it. Must be called in a module worker of a
 * cross-origin isolated page.
 */
export async function createClangd({
  stdinReady,
  stdin,
  stdout,
  ...options
}: ClangdOptions): Promise<Clangd> {
  const reader = createStdinReader({ stdinReady, stdin });
  const clangd = await createModule({ ...options, stdinReady: reader.ready });
  replaceStdio(clangd.FS, reader.read, stdout);
  return clangd;
}
