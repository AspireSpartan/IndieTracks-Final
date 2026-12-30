// `contains` the way PostgreSQL ILIKE reads it: `\` escapes the next character, `%` and `_` are wildcards.
// Only the case-insensitive mode the app uses is allowed, so a case-sensitive filter cannot pass here by accident.
function likeContains(value: unknown, want: object): boolean {
  const { contains, mode, ...rest } = want as { contains?: unknown; mode?: unknown };
  if (Object.keys(rest).length > 0 || mode !== "insensitive" || typeof contains !== "string") {
    throw new Error("The fake table only filters contains with mode insensitive");
  }
  if (typeof value !== "string") return false;
  let source = "";
  for (let i = 0; i < contains.length; i++) {
    const ch = contains[i];
    if (ch === "\\" && i + 1 < contains.length) {
      i += 1;
      source += escapeRegExp(contains[i]);
    } else if (ch === "%") {
      source += ".*";
    } else if (ch === "_") {
      source += ".";
    } else {
      source += escapeRegExp(ch);
    }
  }
  return new RegExp(source, "is").test(value);
}

function escapeRegExp(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

// `gt` and `gte`, on numbers and dates only.
function isAbove(value: unknown, want: object): boolean {
  return Object.entries(want).every(([operator, limit]) => {
    const comparable = (typeof value === "number" && typeof limit === "number") || (value instanceof Date && limit instanceof Date);
    if ((operator !== "gt" && operator !== "gte") || !comparable) throw new Error(`The fake table can't filter with ${operator} like that`);
    const [x, y] = [(value as number | Date).valueOf(), (limit as number | Date).valueOf()];
    return operator === "gt" ? x > y : x >= y;
  });
}

// A `where` the way Prisma reads it, for the fake tables: every filter counts, relations included.
// Anything the fake can't read throws, so a test never passes because a filter was skipped.
export function matches(row: object, where: object): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (key === "OR") return (want as object[]).some((either) => matches(row, either));
    if (key === "AND") return (want as object[]).every((each) => matches(row, each));
    if (want === undefined || !(key in row)) throw new Error(`The fake table can't filter ${key} like that`);
    const value = (row as Record<string, unknown>)[key];
    if (typeof want !== "object" || want === null) return value === want;
    if (value === null) return false;
    if ("contains" in want) return likeContains(value, want);
    if ("gt" in want || "gte" in want) return isAbove(value, want);
    if (Array.isArray(value)) {
      // A list relation: `some` means at least one related row matches.
      const some = (want as { some?: object }).some;
      if (Object.keys(want).join() !== "some" || some === undefined) throw new Error(`The fake table can't filter ${key} like that`);
      return value.some((each) => matches(each, some));
    }
    if (typeof value !== "object") throw new Error(`The fake table can't filter ${key} like that`);
    return matches(value, want);
  });
}
