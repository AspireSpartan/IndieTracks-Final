"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { label: "Collection", href: "/library" },
  { label: "Playlist", href: "/library/playlists" },
  { label: "Create Playlist", href: "/library/playlists/new" },
  { label: "Favorite Tracks", href: "/library/favorites" },
];

/** The library links in the sidebar. The open page is marked with aria-current. */
export function LibraryNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Library">
      <ul className="space-y-4 text-soft">
        {ITEMS.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={pathname === item.href ? "page" : undefined}
              className="hover:text-white aria-[current=page]:font-semibold aria-[current=page]:text-brand"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
