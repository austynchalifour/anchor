"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Chat" },
  { href: "/skills", label: "Skills" },
  { href: "/proposals", label: "Proposals" },
  { href: "/memory", label: "Memory" },
  { href: "/audit", label: "Audit" },
];

export function AppNav() {
  const pathname = usePathname();

  return (
    <aside className="nav">
      <div className="brand">
        Milo
        <span>Local agent gateway</span>
      </div>
      <nav className="nav-links">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            data-active={
              l.href === "/"
                ? pathname === "/"
                : pathname.startsWith(l.href)
            }
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
