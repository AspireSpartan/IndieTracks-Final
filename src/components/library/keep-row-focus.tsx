"use client";

import { useLayoutEffect, useRef, type FocusEvent, type ReactNode } from "react";
import { focusTarget, type FocusedControl } from "./row-focus";

const buttonsOf = (row: Element) => [...row.querySelectorAll("button")];

// The playlist move and remove forms carry their name in a hidden "change" field; the heart is the toggle button.
const nameOf = (button: Element) =>
  button.closest("form")?.querySelector<HTMLInputElement>('input[name="change"]')?.value ??
  (button.hasAttribute("aria-pressed") ? "favorite" : "");

/**
 * Wraps a list of `li[data-row]` rows. When an update removes the focused button (a move button at the end
 * of the list, or a whole removed row), the focus goes to a nearby control instead of the page body.
 */
export function KeepRowFocus({ children }: { children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const focused = useRef<(FocusedControl & { element: Element }) | null>(null);

  function remember(event: FocusEvent) {
    const element: Element = event.target;
    const row = element.closest("li[data-row]");
    if (!row) {
      focused.current = null;
      return;
    }
    const rows = [...(container.current?.querySelectorAll("li[data-row]") ?? [])];
    focused.current = { element, rowId: row.getAttribute("data-row")!, rowIndex: rows.indexOf(row), control: nameOf(element) };
  }

  // Runs after every update of the list.
  useLayoutEffect(() => {
    const last = focused.current;
    if (!last || last.element.isConnected || document.activeElement !== document.body) return;
    focused.current = null;
    const rows = [...container.current!.querySelectorAll("li[data-row]")];
    const target = focusTarget(
      last,
      rows.map((row) => ({ id: row.getAttribute("data-row")!, controls: buttonsOf(row).map(nameOf) })),
    );
    const button = target && buttonsOf(rows[target.rowIndex]).find((candidate) => nameOf(candidate) === target.control);
    (button ?? container.current!).focus();
  });

  return (
    <div ref={container} tabIndex={-1} onFocus={remember}>
      {children}
    </div>
  );
}
