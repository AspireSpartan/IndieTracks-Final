import { LibraryNav } from "@/components/library/library-nav";

// The library pages share this sidebar. On small screens the links come before the page.
export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto grid w-full max-w-350 gap-8 p-4 sm:p-8 lg:grid-cols-[200px_1fr]">
      <aside className="h-fit rounded-lg bg-surface p-4 shadow-lg">
        <h2 className="mb-4 text-lg font-bold uppercase text-brand">Indie Tracks</h2>
        <LibraryNav />
      </aside>
      <main className="min-w-0">{children}</main>
    </div>
  );
}
