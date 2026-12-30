// Pure rules for genre pages and search. No server code here, so tests and the browser can share it.

/** "Drum & Bass" gives "drum-and-bass", "R&B" gives "r-and-b". */
export function genreSlug(name: string): string {
  return name.toLowerCase().replace(/&/g, " and ").trim().split(/\s+/).join("-");
}

/** A page number from the URL. Anything that is not a whole number from 1 up gives page 1. */
export function parsePage(value: string | string[] | undefined): number {
  if (typeof value !== "string" || !/^\d{1,6}$/.test(value)) return 1;
  const page = Number(value);
  return page >= 1 ? page : 1;
}

/** The search text from the URL: first value only, control characters become spaces, trimmed, at most 100 characters. */
export function parseQuery(value: string | string[] | undefined): string {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== "string") return "";
  // Lone surrogates cannot be encoded in a URL, so they become spaces; a cut is by code point, never through an emoji.
  const clean = first
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, " ");
  return [...clean].slice(0, 100).join("").trim();
}

/** The words to match, one at a time: split on spaces, the first 10 only. */
export function searchWords(query: string): string[] {
  return query.split(/\s+/).filter(Boolean).slice(0, 10);
}

/** A word as LIKE text: `\`, `%` and `_` are escaped so they match only themselves. */
export function literalContains(text: string): string {
  return text.replace(/[\\%_]/g, "\\$&");
}
