import { createClangd } from "clangd-wasm";
import type { LspMessage } from "./lsp-client.js";

/** What the page sends to the worker. */
export type WorkerInput =
  | { type: "start"; files: Record<string, string> }
  | { type: "message"; message: LspMessage };

/** What the worker sends to the page. */
export type WorkerOutput =
  | { type: "message"; message: LspMessage }
  | { type: "log"; line: string }
  | { type: "exit"; status: number }
  | { type: "error"; reason: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const input: Uint8Array[] = [];
let offset = 0;
let wake = () => {};

let output: number[] = [];
let bodyLength = -1;

function post(data: WorkerOutput) {
  postMessage(data);
}

function stdinReady(): Promise<void> | undefined {
  return input.length > 0 ? undefined : new Promise((resolve) => (wake = resolve));
}

function stdin(): number | null {
  if (input.length === 0) return null;
  if (offset < input[0].length) return input[0][offset++];
  input.shift();
  offset = 0;
  return null;
}

function stdout(byte: number) {
  output.push(byte);
  if (bodyLength < 0) {
    const header = String.fromCharCode(...output);
    const match = /^Content-Length: (\d+)\r\n\r\n$/.exec(header);
    if (!match) return;
    bodyLength = Number(match[1]);
  } else if (output.length === bodyLength) {
    post({ type: "message", message: JSON.parse(decoder.decode(Uint8Array.from(output))) });
    bodyLength = -1;
  } else {
    return;
  }
  output = [];
}

function send(message: LspMessage) {
  const body = encoder.encode(JSON.stringify({ jsonrpc: "2.0", ...message }));
  input.push(encoder.encode(`Content-Length: ${body.length}\r\n`), encoder.encode("\r\n"), body);
  wake();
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
  if (data.type === "message") send(data.message);
  else start(data.files).catch((error) => post({ type: "error", reason: String(error.stack) }));
};
