import type { Clangd, ClangdOptions } from "./index.js";

export default function createClangd(options: ClangdOptions): Promise<Clangd>;
