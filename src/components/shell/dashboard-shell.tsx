"use client";

import { ArrowLeft, AudioLines, Disc3, LayoutDashboard, Menu, Mic2, Music, UserRound, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogoutButton } from "@/components/auth/logout-button";
import { cn } from "@/lib/utils";

const MENUS = {
  admin: {
    title: "Admin Panel",
    links: [
      { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
      { href: "/admin/users", label: "Users", icon: Users },
      { href: "/admin/producers", label: "Producers", icon: Mic2 },
      { href: "/admin/tracks", label: "Tracks", icon: Music },
      { href: "/admin/albums", label: "Albums", icon: Disc3 },
    ],
  },
  studio: {
    title: "Producer Studio",
    links: [
      { href: "/studio", label: "My tracks", icon: AudioLines },
      { href: "/studio/albums", label: "My albums", icon: Disc3 },
      { href: "/studio/profile", label: "My profile", icon: UserRound },
    ],
  },
};

export function DashboardShell({ area, email, children }: { area: keyof typeof MENUS; email: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { title, links } = MENUS[area];

  return (
    <div className="flex min-h-screen bg-panel text-soft">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="sidebar"
        aria-label={open ? "Close menu" : "Open menu"}
        className="fixed left-4 top-4 z-50 rounded-lg bg-brand p-2 text-surface shadow-md md:hidden"
      >
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
      </button>
      {open && <div aria-hidden onClick={() => setOpen(false)} className="fixed inset-0 z-30 bg-black/50 md:hidden" />}

      <aside
        id="sidebar"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col rounded-r-lg bg-surface p-6 pt-20 shadow-lg md:sticky md:top-0 md:h-screen md:pt-6",
          // "invisible" also keeps the closed menu out of the keyboard tab order.
          !open && "invisible -translate-x-full md:visible md:translate-x-0",
        )}
      >
        <p className="mb-8 text-2xl font-bold text-white">{title}</p>
        <nav aria-label={title} className="flex-1">
          <ul className="space-y-2">
            {links.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setOpen(false)}
                  aria-current={pathname === href ? "page" : undefined}
                  className="flex items-center gap-3 rounded-lg p-3 transition-colors hover:bg-brand hover:text-surface aria-[current=page]:bg-brand/15 aria-[current=page]:text-brand"
                >
                  <Icon aria-hidden className="size-5" />
                  {label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/home" className="flex items-center gap-3 rounded-lg p-3 transition-colors hover:bg-pink hover:text-surface">
                <ArrowLeft aria-hidden className="size-5" />
                Back to listening
              </Link>
            </li>
          </ul>
        </nav>
        <LogoutButton className="w-full rounded-lg bg-pink p-3 text-black hover:bg-pink/85" />
      </aside>

      <main className="min-w-0 flex-1 p-4 pt-20 md:p-8">
        <div className="mb-8 flex items-center justify-end gap-4 rounded-lg bg-surface p-4 shadow-md">
          <span className="truncate">{email}</span>
          <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand font-semibold text-surface">
            {email[0]?.toUpperCase()}
          </span>
        </div>
        {children}
      </main>
    </div>
  );
}
