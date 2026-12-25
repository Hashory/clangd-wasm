// Usage: node smoke-test.mjs [chromium executable]
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";

const page = `<!doctype html><script type="module">
const finish = (body) => fetch("/result", { method: "POST", body });
const worker = new Worker("/smoke-test.worker.js", { type: "module" });
worker.onmessage = ({ data }) => finish(data);
worker.onerror = ({ message }) => finish(message || "The worker failed to load");
</script>`;

const files = {
  "/": ["text/html", () => page],
  "/smoke-test.worker.js": [
    "text/javascript",
    () => readFile(new URL("smoke-test.worker.js", import.meta.url)),
  ],
  "/clangd.js": [
    "text/javascript",
    () => readFile(new URL("dist/clangd.js", import.meta.url)),
  ],
  "/clangd.wasm": [
    "application/wasm",
    () => readFile(new URL("dist/clangd.wasm", import.meta.url)),
  ],
};

const { promise: result, resolve: finish } = Promise.withResolvers();

const server = createServer(async (request, response) => {
  if (request.method === "POST") {
    const body = await text(request);
    response.end();
    if (request.url === "/result") finish(body);
    else console.error(body);
    return;
  }
  const file = files[request.url];
  if (!file) return response.writeHead(404).end();
  const [type, read] = file;
  response.writeHead(200, {
    "Content-Type": type,
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  });
  response.end(await read());
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const profile = await mkdtemp(join(tmpdir(), "clangd-wasm-"));
const browser = spawn(
  process.argv[2] ?? "chromium",
  [
    "--headless",
    "--no-sandbox",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    `http://127.0.0.1:${server.address().port}/`,
  ],
  { stdio: "ignore" },
);
browser.on("error", (error) => finish(String(error)));
browser.on("exit", () => finish("The browser exited early"));
const timeout = setTimeout(() => finish("Timed out"), 180_000);

const outcome = await result;
console.log(outcome);
process.exitCode = outcome === "ok" ? 0 : 1;

clearTimeout(timeout);
server.close();
server.closeAllConnections();
if (browser.exitCode === null && browser.kill()) {
  await new Promise((resolve) => browser.once("exit", resolve));
}
await rm(profile, { recursive: true, force: true, maxRetries: 5 });
