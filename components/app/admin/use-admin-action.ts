"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

/** Runs a console action, shows its answer, and reloads the page's data after a success. */
export function useAdminAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run<R extends { ok: boolean; message: string }>(action: () => Promise<R>, onDone?: (result: R) => void) {
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          toast.error(result.message, { duration: 8000 });
          router.refresh();
          return;
        }
        // A success that needs the Admin's attention (an invite whose email didn't go) is a warning.
        if ("emailed" in result && result.emailed === false) toast.warning(result.message, { duration: 10000 });
        else toast.success(result.message);
        onDone?.(result);
        router.refresh();
      } catch {
        toast.error("We couldn't reach the server. Check your connection and try again.", { duration: 8000 });
      }
    });
  }
  return { pending, run };
}
