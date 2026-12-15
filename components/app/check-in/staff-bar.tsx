import Link from "next/link";

import { SignOutButton } from "@/components/app/manage/sign-out-button";
import { CheckInNav } from "@/components/app/check-in/check-in-nav";
import { atLeast, EVENT_ROLE, type EventRole } from "@/lib/roles";
import { routes } from "@/lib/routes";

type StaffUser = {
  name: string;
  username?: string | null;
  displayUsername?: string | null;
};

/**
 * Who is signed in on the check-in pages, with a way out (back to the dashboard
 * for a manager, and sign out), and the door's three pages.
 */
export function StaffBar({ user, role, slug }: { user: StaffUser; role: EventRole; slug: string }) {
  const name = user.displayUsername ?? user.username ?? user.name;
  const manager = atLeast(role, EVENT_ROLE.MANAGER);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        {manager ? (
          <Link
            href={routes.manage(slug)}
            className="text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            ← Dashboard
          </Link>
        ) : (
          <Link
            href={routes.checkIn(slug)}
            className="text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            Signed in as{" "}
            <span className="font-medium text-foreground">{name}</span>
          </Link>
        )}
        <SignOutButton name={name} event={slug} showName={manager} />
      </div>
      <CheckInNav />
    </>
  );
}
