import { createClangd } from "clangd-wasm";
import type { LspMessage } from "./lsp-client.js";

/** What the page sends to the worker. */
export type WorkerInput =
  | { type: "start"; files: Record<string, string> }
  | { type: "messages"; messages: LspMessage[] }
  | { type: "checkOutput" };

/** What the worker sends to the page. */
export type WorkerOutput =
  | { type: "message"; message: LspMessage }
  | { type: "outputChecked"; unchanged: boolean }
  | { type: "log"; line: string }
  | { type: "exit"; status: number }
  | { type: "error"; reason: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const input: Uint8Array[] = [];
let wake = () => {};

let output = new Uint8Array();
const received: { chunk: Uint8Array; copy: Uint8Array }[] = [];

function post(data: WorkerOutput) {
  postMessage(data);
}

function stdinReady(): Promise<void> | undefined {
  return input.length > 0 ? undefined : new Promise((resolve) => (wake = resolve));
}

function stdin(): Uint8Array | null {
  return input.shift() ?? null;
}

function stdout(chunk: Uint8Array) {
  received.push({ chunk, copy: chunk.slice() });
  output = concat(output, chunk);
  for (;;) {
    const header = /^Content-Length: (\d+)\r\n\r\n/.exec(decoder.decode(output.slice(0, 64)));
    if (!header) return;
    const end = header[0].length + Number(header[1]);
    if (output.length < end) return;
    const body = output.subarray(header[0].length, end);
    post({ type: "message", message: JSON.parse(decoder.decode(body)) });
    output = output.slice(end);
  }
}

function send(messages: LspMessage[]) {
  for (const message of messages) {
    const body = encoder.encode(JSON.stringify({ jsonrpc: "2.0", ...message }));
    input.push(concat(encoder.encode(`Content-Length: ${body.length}\r\n\r\n`), body));
  }
  wake();
}

function concat(first: Uint8Array, second: Uint8Array): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(first.length + second.length);
  joined.set(first);
  joined.set(second, first.length);
  return joined;
}

function isOutputUnchanged(): boolean {
  return received.every(({ chunk, copy }) => chunk.every((byte, index) => byte === copy[index]));
}

async function start(files: Record<string, string>) {
  const clangd = await createClangd({
    thisProgram: "/usr/bin/clangd",
    stdinReady,
    stdin,
    stdout,
    printErr: (line) => post({ type: "log", line }),
  });
  for (const [path, text] of Object.entries(files)) clangd.FS.writeFile(path, text);
  post({ type: "exit", status: await clangd.callMain([]) });
}

onmessage = ({ data }: MessageEvent<WorkerInput>) => {
  if (data.type === "messages") send(data.messages);
  else if (data.type === "checkOutput")
    post({ type: "outputChecked", unchanged: isOutputUnchanged() });
  else start(data.files).catch((error) => post({ type: "error", reason: String(error.stack) }));
};
