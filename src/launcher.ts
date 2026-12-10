/**
 * The command of the package (the bin of package.json, dist/agent-contracts.bundle.mjs, which esbuild.bundle.mjs builds
 * from this module). It turns on the compile cache of Node.js before it loads the CLI (dist/bundle/main.mjs and the
 * chunks that a command loads): Node.js keeps the code that V8 compiled for the modules loaded after the cache is on, and
 * a later run reads it instead of compiling the modules again.
 *
 * Node.js keeps the cache in the directory that NODE_COMPILE_CACHE names, else in node-compile-cache below the temporary
 * directory of the system. enableCompileCache does not throw: where the directory cannot be created or written it returns
 * the status FAILED, and the CLI runs without the cache and writes the same output. NODE_DISABLE_COMPILE_CACHE=1 leaves
 * the cache off.
 */
import { enableCompileCache } from "node:module";

enableCompileCache();

// The path is a value, so that esbuild leaves the CLI out of this module: the CLI is the file next to it.
const cli: string = "./bundle/main.mjs";
await import(cli);
