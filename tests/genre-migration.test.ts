import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Comments are removed first, so only what the database runs is checked.
const sql = () =>
  readFileSync("prisma/migrations/20261230120000_genre_list/migration.sql", "utf8").replace(/--.*$/gm, "");

const rows = () => [...sql().matchAll(/\(\s*'([^']+)',\s*'([^']+)'\s*\)/g)].map(([, id, name]) => ({ id, name }));

const GENRES = [
  "Bass House", "Future House", "House", "Tech House", "Progressive House", "Techno", "Trance",
  "Drum & Bass", "Dubstep", "R&B", "Hip Hop", "Electro", "Budots", "Pop", "Rock", "Indie",
  "Acoustic", "OPM", "Other",
];

it("the migration ships exactly the 19 genres, each with its own id", () => {
  expect(rows().map((row) => row.name)).toEqual(GENRES);
  expect(new Set(rows().map((row) => row.id)).size).toBe(GENRES.length);
});

it("the migration only adds, and leaves a genre that is already there as it is", () => {
  expect(sql()).toContain('ON CONFLICT ("name") DO NOTHING');
  expect(sql()).not.toMatch(/\b(UPDATE|DELETE|DROP)\b/i);
});

it("every genre the demo seed uses is one the migration ships", () => {
  const used = [...readFileSync("prisma/seed.ts", "utf8").matchAll(/genre: "([^"]+)"/g)].map((match) => match[1]);

  expect(used.length).toBeGreaterThan(0);
  expect(used.filter((name) => !rows().some((row) => row.name === name))).toEqual([]);
});
