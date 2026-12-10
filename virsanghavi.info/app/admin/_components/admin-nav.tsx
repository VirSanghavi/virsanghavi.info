"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin", label: "Analytics", match: (p: string) => p === "/admin" },
  { href: "/admin/posts", label: "Posts", match: (p: string) => p.startsWith("/admin/posts") },
  { href: "/admin/pages", label: "Pages", match: (p: string) => p.startsWith("/admin/pages") },
  { href: "/admin/files", label: "Images", match: (p: string) => p.startsWith("/admin/files") },
  { href: "/admin/settings", label: "Settings", match: (p: string) => p.startsWith("/admin/settings") },
];

export function AdminNav() {
  const path = usePathname() ?? "/admin";
  return (
    <nav className="admin-nav" aria-label="Admin sections">
      {LINKS.map((l) => {
        const on = l.match(path);
        return (
          <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined} className={on ? "active" : undefined}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
