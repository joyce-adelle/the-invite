import Link from "next/link";
import { connection } from "next/server";

import { SignUpForm } from "@/components/app/sign-up/sign-up-form";
import { PageHeader } from "@/components/common/page-header";
import { organiserSignUpOpen } from "@/config/organisers";
import { routes } from "@/lib/routes";

/**
 * Signing up makes a new event and its owner's account. Someone already signed
 * in may still use it: the new event gets a new account, and they are signed in
 * to that one. Whether sign-up is open is read when the page is asked for, not
 * when the app is built, so switching it on needs no new build.
 */
export async function SignUpGate() {
  await connection();
  const open = organiserSignUpOpen();
  return (
    <>
      <PageHeader
        variant="public"
        eyebrow="Create an event"
        title="Start your event"
        description={
          open
            ? "Name your event and make your account for it. TheInvite is open to invited organisers while we test it."
            : "Sign-up isn't open yet. TheInvite is open to invited organisers only."
        }
      />
      {open && (
        <div className="mt-10 rounded-2xl border border-border bg-card/60 p-6 shadow-sm sm:p-8">
          <SignUpForm />
        </div>
      )}
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already set up an event? Sign in with its sign-in link, or{" "}
        <Link href={routes.login()} className="font-medium text-primary underline underline-offset-2">
          here
        </Link>
        .
      </p>
    </>
  );
}
