import Link from "next/link";
import { LogoutButton } from "@/components/auth/logout-button";
import { SearchBox } from "@/components/shell/search-box";
import { isAdmin } from "@/lib/permissions";
import { getViewer } from "@/lib/session";

// Give an item an href when you build its page. Until then it shows as dimmed text.
const NAV: { label: string; href?: string }[] = [
  { label: "Home", href: "/home" },
  { label: "Genres", href: "/genres" },
  { label: "Top Charts", href: "/charts" },
  { label: "Albums", href: "/albums" },
  { label: "Trending", href: "/trending" },
];

export async function Header() {
  const viewer = await getViewer();
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 bg-black px-4 py-4 sm:px-8">
      <div className="flex flex-wrap items-center gap-x-10 gap-y-3">
        <Link href="/home" className="text-2xl font-bold tracking-wider sm:text-3xl">
          <span className="text-brand">Indie</span>Tracks
        </Link>
        <nav aria-label="Main">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-dim sm:text-lg">
            {NAV.map(({ label, href }) => (
              <li key={label}>
                {href ? (
                  <Link href={href} className="hover:text-white">
                    {label}
                  </Link>
                ) : (
                  <span title="Not built yet" className="opacity-75">
                    {label}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <SearchBox />
      {viewer ? (
        <div className="flex items-center gap-5 text-soft">
          {isAdmin(viewer) && (
            <Link href="/admin" className="hover:text-white">
              Admin
            </Link>
          )}
          <Link href="/studio" className="hover:text-white">
            Studio
          </Link>
          <LogoutButton className="hover:text-white" />
        </div>
      ) : (
        <Link href="/login" className="rounded-full bg-brand px-6 py-2 font-semibold text-black hover:bg-brand-light">
          Log in
        </Link>
      )}
    </header>
  );
}
