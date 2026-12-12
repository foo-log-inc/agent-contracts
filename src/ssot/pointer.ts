/**
 * The tokens of a JSON Pointer (RFC 6901): a name is a token with `~` written `~0` and `/` written `~1`. The one place
 * that escapes and unescapes them: the positions of the diagnostics, of the order of the members and of the elements that
 * the team interface names are JSON Pointers.
 */

/** The token of the name `name`. */
export function escapePointerToken(name: string): string {
  return name.replace(/~/g, "~0").replace(/\//g, "~1");
}

/** The names of the tokens of the JSON Pointer `pointer` (none for the empty pointer, the whole document). */
export function pointerTokens(pointer: string): string[] {
  return pointer === "" ? [] : pointer.slice(1).split("/").map((raw) => raw.replace(/~1/g, "/").replace(/~0/g, "~"));
}
