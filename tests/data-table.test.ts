import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DataTable } from "@/components/ui/table";

const row = createElement("tr", { key: "1" }, createElement("td", null, "SOF-TEST Song"));

describe("DataTable", () => {
  it("makes the scrolling area reachable by keyboard and names it after the title", () => {
    const html = renderToStaticMarkup(DataTable({ title: "My tracks", columns: ["Title"], empty: "None", children: [row] }));
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="My tracks"');
    expect(html).toContain("focus-visible:outline");
  });

  it("does not make an empty table a focus stop", () => {
    const html = renderToStaticMarkup(DataTable({ title: "My tracks", columns: ["Title"], empty: "None", children: [] }));
    expect(html).toContain("None");
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain('role="region"');
  });
});
