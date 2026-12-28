import { registerHooks } from "node:module";
import { resolveHook } from "./utils/hotreload_loader.ts";

registerHooks({ resolve: resolveHook });

await import("./main.js");
