// Checks a DSL against the Contracts (the route of src/ssot/) and prints the codes of its diagnostics, as JSON: the
// structural faults, then the faults of the references that `validate` reports (each code once).
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { checkDocument } from "../../src/ssot/index.js";

const document = parse(readFileSync(process.argv[2], "utf8")) as unknown;
const { diagnostics, references } = await checkDocument("dsl", document);
const codes = (list: { code: string }[]): string[] => [...new Set(list.map((d) => d.code))].sort();
process.stdout.write(`${JSON.stringify({ diagnostics: codes(diagnostics), references: codes(references.validate) })}\n`);
