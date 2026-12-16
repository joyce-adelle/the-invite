"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { routes } from "@/lib/routes";

/** Signs out and goes back to the sign-in page (the event's, when given). `showName: false` when the name is already shown nearby. */
export function SignOutButton({ name, event, showName = true }: { name: string; event?: string; showName?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleSignOut() {
    setPending(true);
    try {
      await authClient.signOut();
    } finally {
      router.replace(routes.login({ event }));
      router.refresh();
    }
  }

  return (
    <div className="flex items-center gap-3">
      {showName && <span className="hidden text-sm text-muted-foreground sm:inline">{name}</span>}
      <Button variant="outline" size="sm" onClick={handleSignOut} disabled={pending} aria-label="Sign out">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <LogOut aria-hidden />}
        <span className="hidden sm:inline">Sign out</span>
      </Button>
    </div>
  );
}
