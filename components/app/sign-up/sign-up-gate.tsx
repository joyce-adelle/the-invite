import Link from "next/link";
import { connection } from "next/server";

import { SignUpForm } from "@/components/app/sign-up/sign-up-form";
import { PageHeader } from "@/components/common/page-header";
import { findUsableInvite } from "@/lib/invites";
import { routes } from "@/lib/routes";

/**
 * Signing up makes a new event and its owner's account, and needs an invite
 * link (/signup?invite=…). Without one, or with one that can't be used, the page
 * says so; a used, cancelled, expired and made-up link all look the same.
 * Someone already signed in may still use it: the new event gets a new account,
 * and they are signed in to that one.
 */
export async function SignUpGate({ searchParams }: { searchParams: PageProps<"/signup">["searchParams"] }) {
  // Whether the link still works depends on the time now, so this renders per request.
  await connection();
  const token = (await searchParams).invite;
  const invite = token ? await findUsableInvite(token) : null;

  return (
    <>
      <PageHeader
        variant="public"
        eyebrow="Create an event"
        title="Start your event"
        description={
          invite
            ? "Name your event and make your account for it."
            : token
              ? "This invite link can't be used any more: it may have been used already, cancelled, or run out. Ask us for a new one."
              : "TheInvite is open to invited organisers while we test it. If you were invited, open the link in your invitation email."
        }
      />
      {invite && (
        <div className="mt-10 rounded-2xl border border-border bg-card/60 p-6 shadow-sm sm:p-8">
          <SignUpForm invite={token as string} email={invite.email} />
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
