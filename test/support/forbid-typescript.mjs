// Preloaded with `node --import`: any attempt to resolve the `typescript` package fails the process.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "typescript" || specifier.startsWith("typescript/")) {
      throw new Error(`typescript was loaded (from ${String(context.parentURL)})`);
    }
    return nextResolve(specifier, context);
  },
});
