import type { WorkerInput, WorkerOutput } from "./clangd.worker.js";

/** A JSON-RPC message of the Language Server Protocol. */
export interface LspMessage {
  id?: number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
}

/** A file that is open in clangd. */
export interface OpenFile {
  /** The codes of the diagnostics that clangd published for the file. */
  diagnosticCodes: string[];

  /** Requests completion right after the first occurrence of `prefix`. */
  completeAfter(prefix: string): Promise<string[]>;
}

const home = "/home/web_user";

/** A client for a clangd that runs in a worker. */
export class LspClient {
  #worker = new Worker(new URL("./clangd.worker.ts", import.meta.url), { type: "module" });
  #nextId = 0;

  /** Rejects when the worker fails. */
  #failure = new Promise<never>((_, reject) => {
    this.#worker.addEventListener("error", ({ message }) =>
      reject(new Error(message || "The worker failed to load")),
    );
    this.#worker.addEventListener("message", ({ data }: MessageEvent<WorkerOutput>) => {
      if (data.type === "error") reject(new Error(data.reason));
      if (data.type === "log") console.log(data.line);
    });
  });

  private constructor() {}

  /** Starts clangd with the given files in its home directory. */
  static async start(files: Record<string, string>): Promise<LspClient> {
    const client = new LspClient();
    client.#post({
      type: "start",
      files: Object.fromEntries(
        Object.entries(files).map(([name, text]) => [`${home}/${name}`, text]),
      ),
    });
    await client.#request("initialize", { processId: null, rootUri: null, capabilities: {} });
    client.#notify("initialized", {});
    return client;
  }

  /** Opens a file in the home directory and waits for its diagnostics. */
  async open(name: string, languageId: string, text: string): Promise<OpenFile> {
    const uri = `file://${home}/${name}`;
    const published = this.#waitFor((output) => {
      if (output.type !== "message") return;
      if (output.message.method !== "textDocument/publishDiagnostics") return;
      const params = output.message.params as { uri: string; diagnostics: { code: string }[] };
      return params.uri === uri ? params.diagnostics : undefined;
    });
    this.#notify("textDocument/didOpen", { textDocument: { uri, languageId, version: 1, text } });
    const diagnostics = await published;

    return {
      diagnosticCodes: diagnostics.map(({ code }) => code),
      completeAfter: async (prefix) => {
        const lines = text.slice(0, text.indexOf(prefix) + prefix.length).split("\n");
        const { items } = (await this.#request("textDocument/completion", {
          textDocument: { uri },
          position: { line: lines.length - 1, character: lines[lines.length - 1].length },
        })) as { items: { filterText: string }[] };
        return items.map(({ filterText }) => filterText);
      },
    };
  }

  /** Stops clangd and returns its exit status. */
  async shutdown(): Promise<number> {
    await this.#request("shutdown");
    const exited = this.#waitFor((output) => (output.type === "exit" ? output.status : undefined));
    this.#notify("exit");
    return exited;
  }

  async #request(method: string, params?: unknown): Promise<unknown> {
    const id = this.#nextId++;
    const response = this.#waitFor((output) =>
      output.type === "message" && output.message.id === id ? output.message : undefined,
    );
    this.#post({ type: "message", message: { id, method, params } });
    const { result, error } = await response;
    if (error) throw new Error(`${method}: ${JSON.stringify(error)}`);
    return result;
  }

  #notify(method: string, params?: unknown) {
    this.#post({ type: "message", message: { method, params } });
  }

  #post(data: WorkerInput) {
    this.#worker.postMessage(data);
  }

  /** Waits for the first worker output that `select` returns a value for. */
  #waitFor<T>(select: (output: WorkerOutput) => T | undefined): Promise<T> {
    const selected = new Promise<T>((resolve) => {
      const listener = ({ data }: MessageEvent<WorkerOutput>) => {
        const value = select(data);
        if (value === undefined) return;
        this.#worker.removeEventListener("message", listener);
        resolve(value);
      };
      this.#worker.addEventListener("message", listener);
    });
    return Promise.race([selected, this.#failure]);
  }
}
