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

  /** The messages of the same diagnostics. */
  diagnosticMessages: string[];

  /** Requests completion right after the first occurrence of `prefix`. */
  completeAfter(prefix: string): Promise<string[]>;
}

interface Diagnostic {
  code: string;
  message: string;
}

const home = "/home/web_user";

/** A client for a clangd that runs in a worker. */
export class LspClient {
  #worker = new Worker(new URL("./clangd.worker.ts", import.meta.url), { type: "module" });
  #nextId = 0;

  /** The lines that clangd has logged so far. */
  readonly log: string[] = [];

  /** Rejects when the worker fails. */
  #failure = new Promise<never>((_, reject) => {
    this.#worker.addEventListener("error", ({ message }) =>
      reject(new Error(message || "The worker failed to load")),
    );
    this.#worker.addEventListener("message", ({ data }: MessageEvent<WorkerOutput>) => {
      if (data.type === "error") reject(new Error(data.reason));
      if (data.type === "log") {
        this.log.push(data.line);
        console.log(data.line);
      }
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
    await client.request("initialize", { processId: null, rootUri: null, capabilities: {} });
    client.#notify("initialized", {});
    return client;
  }

  /** Opens a file in the home directory and waits for its diagnostics. */
  async open(name: string, languageId: string, text: string): Promise<OpenFile> {
    const uri = `file://${home}/${name}`;
    const published = this.#waitFor((output) => {
      if (output.type !== "message") return;
      if (output.message.method !== "textDocument/publishDiagnostics") return;
      const params = output.message.params as { uri: string; diagnostics: Diagnostic[] };
      return params.uri === uri ? params.diagnostics : undefined;
    });
    this.#notify("textDocument/didOpen", { textDocument: { uri, languageId, version: 1, text } });
    const diagnostics = await published;

    return {
      diagnosticCodes: diagnostics.map(({ code }) => code),
      diagnosticMessages: diagnostics.map(({ message }) => message),
      completeAfter: async (prefix) => {
        const lines = text.slice(0, text.indexOf(prefix) + prefix.length).split("\n");
        const { items } = (await this.request("textDocument/completion", {
          textDocument: { uri },
          position: { line: lines.length - 1, character: lines[lines.length - 1].length },
        })) as { items: { filterText: string }[] };
        return items.map(({ filterText }) => filterText);
      },
    };
  }

  /** Stops clangd and returns its exit status. */
  async shutdown(): Promise<number> {
    await this.request("shutdown");
    const exited = this.#waitFor((output) => (output.type === "exit" ? output.status : undefined));
    this.#notify("exit");
    return exited;
  }

  /** Sends a request and returns its result. */
  async request(method: string, params?: unknown): Promise<unknown> {
    const [result] = await this.requestAll([{ method, params }]);
    return result;
  }

  /** Queues all requests before clangd can read any, and returns their results. */
  async requestAll(requests: { method: string; params?: unknown }[]): Promise<unknown[]> {
    const messages = requests.map((request) => ({ id: this.#nextId++, ...request }));
    const responses = messages.map(({ id }) =>
      this.#waitFor((output) =>
        output.type === "message" && output.message.id === id ? output.message : undefined,
      ),
    );
    this.#post({ type: "messages", messages });
    return (await Promise.all(responses)).map(({ result, error }, index) => {
      if (error) throw new Error(`${messages[index].method}: ${JSON.stringify(error)}`);
      return result;
    });
  }

  /** Whether all chunks passed to `stdout` still have their original content. */
  async isOutputUnchanged(): Promise<boolean> {
    const checked = this.#waitFor((output) =>
      output.type === "outputChecked" ? output.unchanged : undefined,
    );
    this.#post({ type: "checkOutput" });
    return checked;
  }

  #notify(method: string, params?: unknown) {
    this.#post({ type: "messages", messages: [{ method, params }] });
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
