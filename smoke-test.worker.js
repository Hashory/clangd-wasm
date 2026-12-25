import createClangd from "./clangd.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const input = [];
let offset = 0;
let wake = () => {};

let output = [];
let bodyLength = -1;
let receive = () => {};

const clangd = await createClangd({
  thisProgram: "/usr/bin/clangd",
  locateFile: (path) => new URL(path, import.meta.url).href,
  stdinReady: () =>
    input.length > 0 ? undefined : new Promise((resolve) => (wake = resolve)),
  stdin: () => {
    if (input.length === 0) return null;
    if (offset < input[0].length) return input[0][offset++];
    input.shift();
    offset = 0;
    return null;
  },
  stdout: (byte) => {
    output.push(byte);
    if (bodyLength < 0) {
      const header = String.fromCharCode(...output);
      const match = /^Content-Length: (\d+)\r\n\r\n$/.exec(header);
      if (!match) return;
      bodyLength = Number(match[1]);
    } else if (output.length === bodyLength) {
      receive(JSON.parse(decoder.decode(Uint8Array.from(output))));
      bodyLength = -1;
    } else {
      return;
    }
    output = [];
  },
  printErr: (line) => fetch("/log", { method: "POST", body: line }),
});

function send(message) {
  const body = encoder.encode(JSON.stringify({ jsonrpc: "2.0", ...message }));
  input.push(
    encoder.encode(`Content-Length: ${body.length}\r\n`),
    encoder.encode("\r\n"),
    body,
  );
  wake();
}

function waitFor(matches) {
  return new Promise((resolve) => {
    receive = (message) => matches(message) && resolve(message);
  });
}

let nextId = 0;
async function request(method, params) {
  const id = nextId++;
  const response = waitFor((message) => message.id === id);
  send({ id, method, params });
  const { result, error } = await response;
  if (error) throw new Error(`${method}: ${JSON.stringify(error)}`);
  return result;
}

function assertEqual(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

async function check(fileName, languageId, text, completeAfter, expected) {
  const uri = `file:///home/web_user/${fileName}`;
  const published = waitFor(
    ({ method, params }) =>
      method === "textDocument/publishDiagnostics" && params.uri === uri,
  );
  send({
    method: "textDocument/didOpen",
    params: { textDocument: { uri, languageId, version: 1, text } },
  });
  const { diagnostics } = (await published).params;
  assertEqual(
    diagnostics.map(({ code }) => code),
    ["undeclared_var_use"],
    `${fileName} diagnostics`,
  );

  const before = text
    .slice(0, text.indexOf(completeAfter) + completeAfter.length)
    .split("\n");
  const { items } = await request("textDocument/completion", {
    textDocument: { uri },
    position: { line: before.length - 1, character: before.at(-1).length },
  });
  assertEqual(
    items.some(({ filterText }) => filterText === expected),
    true,
    `${fileName} completes ${expected}`,
  );
}

async function run() {
  clangd.FS.writeFile(
    "/home/web_user/.clangd",
    "CompileFlags:\n  Add: [-DFROM_CONFIG=1]\n",
  );
  const exited = clangd.callMain([]);

  await request("initialize", {
    processId: null,
    rootUri: null,
    capabilities: {},
  });
  send({ method: "initialized", params: {} });

  await check(
    "main.cpp",
    "cpp",
    `#include <vector>
int main() {
  std::vector<int> values;
  values.push_back(FROM_CONFIG);
  missing;
}
`,
    "values.",
    "push_back",
  );
  await check(
    "main.c",
    "c",
    `#include <stdio.h>
int main(void) {
  printf("%d", FROM_CONFIG);
  missing;
}
`,
    "  prin",
    "printf",
  );

  await request("shutdown");
  send({ method: "exit" });
  assertEqual(await exited, 0, "exit status");
}

run().then(
  () => postMessage("ok"),
  (error) => postMessage(String(error.stack)),
);
