import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Supabase can expose the public schema through its web API. Row level security with no policies
// blocks that route, while Prisma still works because it connects as the owner of the tables.
it("every table created by a migration has row level security on", () => {
  const sql = readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => readFileSync(`prisma/migrations/${entry.name}/migration.sql`, "utf8"))
    .join("\n");
  const names = (pattern: RegExp) => [...sql.matchAll(pattern)].map((match) => match[1]);
  const created = names(/CREATE TABLE "(\w+)"/g);
  const secured = new Set(names(/ALTER TABLE "(\w+)" ENABLE ROW LEVEL SECURITY/g));

  expect(created.length).toBeGreaterThan(0);
  expect(created.filter((table) => !secured.has(table))).toEqual([]);
});
