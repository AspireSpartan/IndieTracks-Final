import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Comments are removed first, so only what the database runs is checked.
const sql = () =>
  readFileSync("prisma/migrations/20261230230000_artist_profiles/migration.sql", "utf8").replace(/--.*$/gm, "");

const statements = () =>
  sql()
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);

const ROLES = [
  "DJ", "PRODUCER", "SINGER", "RAPPER", "SONGWRITER", "BAND", "INSTRUMENTALIST", "SOUND_ENGINEER",
];

it("the migration creates the ArtistRole type with exactly the eight roles, in order", () => {
  const types = [...sql().matchAll(/CREATE TYPE "(\w+)" AS ENUM \(([^)]*)\)/g)];

  expect(types.map(([, name]) => name)).toEqual(["ArtistRole"]);
  expect([...types[0][2].matchAll(/'([^']*)'/g)].map(([, value]) => value)).toEqual(ROLES);
});

it("the migration alters only ProducerProfile, and only by adding columns", () => {
  const others = statements().filter((statement) => !statement.startsWith('CREATE TYPE "ArtistRole"'));

  expect(others.length).toBeGreaterThan(0);
  for (const statement of others) {
    const table = 'ALTER TABLE "ProducerProfile" ';
    expect(statement.startsWith(table), statement).toBe(true);
    for (const clause of statement.slice(table.length).split(",")) expect(clause.trim()).toMatch(/^ADD COLUMN\s/);
  }
});

it("the migration cannot lose data or fail on rows that are already there", () => {
  expect(sql()).not.toMatch(/\b(DROP|DELETE|UPDATE)\b|\bCREATE\s+TABLE\b/i);

  const required = sql()
    .split(/[,;]/)
    .filter((clause) => /\bNOT\s+NULL\b/i.test(clause) && !/\bDEFAULT\b/i.test(clause));
  expect(required).toEqual([]);
});
