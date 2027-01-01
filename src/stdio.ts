import type { EmscriptenFileSystem } from "./clangd.js";
import type { ClangdOptions } from "./index.js";

const LINE_FEED = 10;

/** Waits for input and passes it to clangd. */
export interface StdinReader {
  /** Called by clangd before every C-level read. */
  ready: () => Promise<void> | undefined;

  /** Fills `target` from the current message and returns the number of bytes. */
  read: (target: Uint8Array) => number;
}

/**
 * Creates a reader that never returns bytes of a header and a body together.
 *
 * clangd calls `ready` even when C's own buffer still holds input. Ending the
 * first read at the blank line keeps the body here, so `ready` knows that
 * clangd does not have to wait.
 */
export function createStdinReader({
  stdinReady,
  stdin,
}: Pick<ClangdOptions, "stdinReady" | "stdin">): StdinReader {
  let parts: Uint8Array[] = [];

  return {
    ready: () => (parts.length > 0 ? undefined : stdinReady()),
    read(target) {
      if (parts.length === 0) parts = splitMessage(stdin() ?? new Uint8Array());
      if (parts.length === 0) return 0;

      const bytes = parts[0].subarray(0, target.length);
      target.set(bytes);
      if (bytes.length === parts[0].length) parts.shift();
      else parts[0] = parts[0].subarray(bytes.length);
      return bytes.length;
    },
  };
}

/** Splits a message after the blank line that ends its header. */
function splitMessage(message: Uint8Array): Uint8Array[] {
  let end = message.indexOf(LINE_FEED);
  while (end !== -1 && message[end - 2] !== LINE_FEED) end = message.indexOf(LINE_FEED, end + 1);
  return [message.subarray(0, end + 1), message.subarray(end + 1)].filter(
    (part) => part.length > 0,
  );
}

/** Replaces Emscripten's byte-based standard input and output. */
export function replaceStdio(
  FS: EmscriptenFileSystem,
  read: StdinReader["read"],
  stdout: ClangdOptions["stdout"],
): void {
  const stdinDevice = FS.makedev(100, 0);
  const stdoutDevice = FS.makedev(100, 1);

  FS.registerDevice(stdinDevice, {
    read: (_stream, buffer, offset, length) => read(viewBytes(buffer, offset, length)),
  });
  FS.registerDevice(stdoutDevice, {
    write(_stream, buffer, offset, length) {
      // The view is WebAssembly memory, which clangd reuses.
      stdout(viewBytes(buffer, offset, length).slice());
      return length;
    },
  });

  FS.unlink("/dev/stdin");
  FS.unlink("/dev/stdout");
  FS.mkdev("/dev/stdin", stdinDevice);
  FS.mkdev("/dev/stdout", stdoutDevice);

  // open() takes the lowest free file descriptor.
  FS.close(FS.getStream(0));
  FS.close(FS.getStream(1));
  FS.open("/dev/stdin", "r");
  FS.open("/dev/stdout", "w");
}

function viewBytes(buffer: ArrayBufferView, offset: number, length: number): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length);
}
