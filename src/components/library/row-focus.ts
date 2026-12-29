export type Row = { id: string; controls: string[] };
export type FocusedControl = { rowId: string; rowIndex: number; control: string };

/**
 * Picks the control that takes the focus when the focused row button has disappeared: the same row's
 * other move button, or else the matching button on the row now in its place. Null when no row is left.
 */
export function focusTarget(last: FocusedControl, rows: Row[]): { rowIndex: number; control: string } | null {
  let rowIndex = rows.findIndex((row) => row.id === last.rowId);
  if (rowIndex === -1) rowIndex = Math.min(last.rowIndex, rows.length - 1);
  const row = rows[rowIndex];
  if (!row) return null;
  const other = last.control === "up" ? "down" : last.control === "down" ? "up" : last.control;
  const control = [last.control, other, "remove", "favorite"].find((name) => row.controls.includes(name));
  return { rowIndex, control: control ?? row.controls[0] };
}
