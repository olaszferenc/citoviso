// Worker-thread entry for leadListWorker.ts. The console runs under tsx, but tsx's loader is not
// active in a worker thread by itself ("Unknown file extension .ts", measured 2026-11-29), so the
// worker registers it first and then loads the TypeScript module the console itself would run.
import { register } from "tsx/esm/api";

register();
await import("./leadListWorker.ts");
