import Link from "next/link";

/** Previous, "Page N of M" and Next. Shows nothing when there is only one page. */
export function PageLinks({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  const link = "rounded-full bg-surface px-4 py-2 hover:text-white";
  return (
    <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-4 text-soft">
      {page > 1 ? (
        <Link href={href(page - 1)} rel="prev" className={link}>
          Previous
        </Link>
      ) : (
        <span className="px-4 py-2 text-dim">Previous</span>
      )}
      <span className="text-dim">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link href={href(page + 1)} rel="next" className={link}>
          Next
        </Link>
      ) : (
        <span className="px-4 py-2 text-dim">Next</span>
      )}
    </nav>
  );
}
