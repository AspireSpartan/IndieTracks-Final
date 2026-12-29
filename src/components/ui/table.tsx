/** A titled table that scrolls sideways on small screens and explains itself when empty. */
export function DataTable({ title, columns, empty, heading: Heading = "h1", children }: {
  title: string;
  /** "h2" when the page already has a heading above the table. */
  heading?: "h1" | "h2";
  columns: string[];
  empty: string;
  children: React.ReactNode[];
}) {
  return (
    <section>
      <Heading className="mb-6 text-2xl font-bold text-white sm:text-3xl">{title}</Heading>
      {/* Focusable only when it holds a table, so a keyboard user can scroll it sideways. */}
      <div
        tabIndex={children.length === 0 ? undefined : 0}
        role={children.length === 0 ? undefined : "region"}
        aria-label={children.length === 0 ? undefined : title}
        className="overflow-x-auto rounded-lg bg-surface shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {children.length === 0 ? (
          <p className="p-6 text-dim">{empty}</p>
        ) : (
          <table className="w-full text-left text-sm [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3 [&_tr+tr]:border-t">
            <thead className="border-b text-dim">
              <tr>
                {columns.map((column) => (
                  <th key={column} scope="col" className="font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{children}</tbody>
          </table>
        )}
      </div>
    </section>
  );
}

const TONES: Record<string, string> = {
  ACTIVE: "text-brand",
  APPROVED: "text-brand",
  PUBLISHED: "text-brand",
  PENDING: "text-amber-300",
  DRAFT: "text-amber-300",
  SUSPENDED: "text-red-400",
  REJECTED: "text-red-400",
  REMOVED: "text-red-400",
};

export function Status({ value }: { value: string }) {
  return <span className={`font-semibold ${TONES[value] ?? "text-soft"}`}>{value[0] + value.slice(1).toLowerCase()}</span>;
}
