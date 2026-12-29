// A `where` the way Prisma reads it, for the fake tables: every filter counts, relations included.
// Anything the fake can't read throws, so a test never passes because a filter was skipped.
export function matches(row: object, where: object): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (key === "OR") return (want as object[]).some((either) => matches(row, either));
    if (want === undefined || !(key in row)) throw new Error(`The fake table can't filter ${key} like that`);
    const value = (row as Record<string, unknown>)[key];
    if (typeof want !== "object" || want === null) return value === want;
    if (value === null) return false;
    if (typeof value !== "object" || Array.isArray(value)) throw new Error(`The fake table can't filter ${key} like that`);
    return matches(value, want);
  });
}
