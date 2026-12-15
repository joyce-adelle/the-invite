import Link from "next/link";

import { SignOutButton } from "@/components/app/admin/sign-out-button";
import { CheckInNav } from "@/components/app/check-in/check-in-nav";
import { atLeast, EVENT_ROLE, type EventRole } from "@/lib/roles";

type StaffUser = {
  name: string;
  username?: string | null;
  displayUsername?: string | null;
};

/**
 * Who is signed in on the check-in pages, with a way out (back to the dashboard
 * for an admin, and sign out), and the door's three pages.
 */
export function StaffBar({ user, role }: { user: StaffUser; role: EventRole }) {
  const name = user.displayUsername ?? user.username ?? user.name;
  const admin = atLeast(role, EVENT_ROLE.ADMIN);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        {admin ? (
          <Link
            href="/admin"
            className="text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            ← Dashboard
          </Link>
        ) : (
          <Link
            href="/check-in"
            className="text-sm text-muted-foreground transition-colors hover:text-primary"
          >
            Signed in as{" "}
            <span className="font-medium text-foreground">{name}</span>
          </Link>
        )}
        <SignOutButton name={name} showName={admin} />
      </div>
      <CheckInNav />
    </>
  );
}
