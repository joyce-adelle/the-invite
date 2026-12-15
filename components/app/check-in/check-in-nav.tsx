"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useEvent } from "@/components/app/event-context";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** The door's three jobs, for staff and managers alike. */
export function CheckInNav() {
  const { slug } = useEvent();
  const pathname = usePathname();
  const TABS = [
    { href: routes.checkIn(slug), label: "Scan QR" },
    { href: routes.checkInPrinted(slug), label: "Printed cards" },
    { href: routes.checkInProgress(slug), label: "Progress" },
  ];
  return (
    <nav aria-label="Check-in" className="mb-6 grid grid-cols-3 gap-1 rounded-xl border bg-card/80 p-1 backdrop-blur-sm">
      {TABS.map((tab) => {
        // A scanned QR link (/check-in/<code>) belongs to "Scan QR".
        const active =
          tab.href === routes.checkIn(slug)
            ? !TABS.slice(1).some((t) => pathname.startsWith(t.href))
            : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-2 py-2 text-center text-sm font-medium transition-colors",
              active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
