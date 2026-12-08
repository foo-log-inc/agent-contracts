// Checks the sample DSL against the Contracts (the route of src/ssot/) and prints the number of diagnostics.
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { checkDocument } from "../../src/ssot/index.js";

const document = parse(readFileSync(process.argv[2], "utf8")) as unknown;
const { diagnostics, value } = await checkDocument("dsl", document);
process.stdout.write(`${diagnostics.length} ${value === undefined ? "invalid" : "valid"}\n`);
