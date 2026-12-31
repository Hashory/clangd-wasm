import createModule from "./clangd.js";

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
   * Called before every read from `stdin`. clangd waits for the returned
   * promise, or reads at once when it returns `undefined`.
   */
  stdinReady: () => Promise<void> | undefined;

  /**
   * Returns the next input byte, or `null` at the end of a chunk.
   *
   * End each header line, the blank line and the message body with its own
   * `null`. Otherwise clangd waits for input it already has.
   */
  stdin: () => number | null;

  /** Receives each output byte. */
  stdout: (byte: number) => void;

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
export const createClangd: (options: ClangdOptions) => Promise<Clangd> =
  createModule;
