"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";

import { CopyField } from "@/components/common/copy-field";
import Field from "@/components/common/field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signUpAction } from "@/lib/actions/sign-up";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { MIN_PASSWORD_LENGTH, USERNAME_MAX_LENGTH } from "@/lib/validation/account";
import { EVENT_NAME_MAX, slugFromName } from "@/lib/validation/event";
import { signUpSchema, type SignUpField } from "@/lib/validation/sign-up";

type Values = Record<SignUpField, string>;
type Errors = Partial<Record<SignUpField, string>>;
type Done = { slug: string; eventName: string; signedIn: boolean };

/**
 * The event's name and the owner's account, from an invite (whose email is
 * theirs and can't be changed). Checked here for quick feedback and again by
 * the server action.
 */
export function SignUpForm({ invite, email }: { invite: string; email: string }) {
  const [values, setValues] = useState<Values>({ eventName: "", username: "", password: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState<string>();
  const [showPassword, setShowPassword] = useState(false);
  const [done, setDone] = useState<Done>();
  const [pending, startTransition] = useTransition();

  if (done) return <SignedUp {...done} username={values.username} />;

  const set = (field: SignUpField) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setMessage(undefined);
    const parsed = signUpSchema.safeParse(values);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) next[issue.path[0] as SignUpField] ??= issue.message;
      setErrors(next);
      return;
    }
    startTransition(async () => {
      try {
        const result = await signUpAction(invite, values);
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          setMessage(result.message);
          return;
        }
        setDone({ slug: result.slug, eventName: result.eventName, signedIn: result.signedIn });
      } catch (error) {
        // Signed in: the action sends them on to their event (a redirect, not a failure).
        if (typeof (error as { digest?: unknown })?.digest === "string" && (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")) throw error;
        setMessage("We couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  const input = (field: SignUpField) => ({
    id: `signup-${field}`,
    name: field,
    value: values[field],
    onChange: set(field),
    disabled: pending,
    "aria-invalid": Boolean(errors[field]),
    className: "h-11 bg-card px-3.5",
  });
  const preview = values.eventName.trim() ? slugFromName(values.eventName) : null;

  return (
    <form onSubmit={submit} noValidate className="space-y-6" aria-label="Create your event">
      {message && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {message}
        </p>
      )}
      <Field
        id="signup-eventName"
        label="Your event's name"
        error={errors.eventName}
        hint={preview ? `Its address will be made from the name: ${preview}` : "Like “Ada & Tunde’s Wedding”. You can change the name later."}
        input={<Input {...input("eventName")} autoComplete="off" maxLength={EVENT_NAME_MAX + 20} />}
      />
      <Field
        id="signup-username"
        label="Your username"
        error={errors.username}
        hint="What you'll sign in to this event with. Letters, numbers, dots and underscores."
        input={<Input {...input("username")} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={USERNAME_MAX_LENGTH + 10} />}
      />
      <Field
        id="signup-email"
        label="Your email"
        hint="From your invite. We'll use it to reach you about this event; you don't sign in with it."
        input={<Input id="signup-email" value={email} readOnly className="h-11 bg-muted/50 px-3.5" />}
      />
      <Field
        id="signup-password"
        label="Password"
        error={errors.password}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        input={
          <div className="relative">
            <Input {...input("password")} type={showPassword ? "text" : "password"} autoComplete="new-password" className="h-11 bg-card px-3.5 pr-11" />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setShowPassword((shown) => !shown)}
              disabled={pending}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground"
            >
              {showPassword ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </Button>
          </div>
        }
      />
      <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {pending ? "Creating your event…" : "Create event"}
      </Button>
    </form>
  );
}

/**
 * After signing up when signing in didn't work (a signed-in owner is sent to
 * their event's setup instead): the two links to keep, then on to sign in.
 */
function SignedUp({ slug, eventName, username }: Done & { username: string }) {
  return (
    <div className="space-y-6" role="status">
      <div className="space-y-2">
        <h2 className="font-display text-2xl text-primary">{eventName} is ready to set up</h2>
        <p className="text-sm text-muted-foreground">
          Sign in with the link below as <span className="font-medium text-foreground">{username}</span>.{" "}
          Guests can&apos;t see the event until you publish it.
        </p>
      </div>
      <div className="rounded-lg border border-gold/40 bg-secondary/60 px-4 py-3 text-sm">
        <span className="font-medium">Save your sign-in link now.</span> You and your staff sign in to this event with it, and nowhere else
        asks for the event. Bookmark it or keep it somewhere safe.
      </div>
      <CopyField id="signin-link" label="Sign-in link" path={routes.login({ event: slug })} />
      <CopyField
        id="guest-link"
        label="Guest link"
        path={routes.event(slug)}
        hint="Share this with your guests once the event is published."
      />
      <Link href={routes.login({ event: slug })} className={cn(buttonVariants({ size: "lg" }), "h-11 w-full text-base")}>
        Sign in to your event <ArrowRight aria-hidden />
      </Link>
    </div>
  );
}
