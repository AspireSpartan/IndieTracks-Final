import { describe, expect, it } from "vitest";
import { focusTarget } from "@/components/library/row-focus";

const row = (id: string, ...controls: string[]) => ({ id, controls: ["favorite", ...controls] });
const last = (rowId: string, rowIndex: number, control: string) => ({ rowId, rowIndex, control });

describe("where focus goes when the focused row button disappears", () => {
  it("Move down on the new last row goes to that row's Move up", () => {
    const rows = [row("b", "down", "remove"), row("a", "up", "remove")];
    expect(focusTarget(last("a", 0, "down"), rows)).toEqual({ rowIndex: 1, control: "up" });
  });

  it("Move up on the new first row goes to that row's Move down", () => {
    const rows = [row("b", "down", "remove"), row("a", "up", "remove")];
    expect(focusTarget(last("b", 1, "up"), rows)).toEqual({ rowIndex: 0, control: "down" });
  });

  it("Remove goes to Remove on the row that took its place", () => {
    const rows = [row("a", "down", "remove"), row("c", "up", "remove")];
    expect(focusTarget(last("b", 1, "remove"), rows)).toEqual({ rowIndex: 1, control: "remove" });
  });

  it("removing the last row goes to the one above", () => {
    expect(focusTarget(last("b", 1, "remove"), [row("a", "remove")])).toEqual({ rowIndex: 0, control: "remove" });
  });

  it("a heart that removed its row goes to the next heart", () => {
    expect(focusTarget(last("a", 0, "favorite"), [row("b")])).toEqual({ rowIndex: 0, control: "favorite" });
  });

  it("has no row to go to when the list is empty", () => {
    expect(focusTarget(last("a", 0, "remove"), [])).toBeNull();
  });
});
