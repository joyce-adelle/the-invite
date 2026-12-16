"use client";

import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import Field from "@/components/common/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { routes } from "@/lib/routes";
import { signInUsername } from "@/lib/validation/account";
import { useEffect, useRef, useState } from "react";

const INVALID_CREDENTIALS = "Incorrect username or password.";
const TOO_MANY_ATTEMPTS =
  "Too many attempts. Please wait a minute and try again.";
const GENERIC_ERROR = "We couldn't sign you in. Please try again.";
// Only reachable with the right password, so it gives nothing away.
const DISABLED = "This account has been disabled. Please ask an event manager.";

/** The event staff last signed in to on this device, so they don't type it every time. */
const REMEMBERED_EVENT = "the-invite:staff-event";

/**
 * `next` is an address already checked by the server (safeReturnPath). Without
 * one, sign-in goes to the dashboard, which sends a check-in account on to its
 * own check-in page. `event` is the address (slug) from the sign-in link, if
 * it had one: an event's staff sign in with it ("<event>:<name>"), and the
 * platform's own admin leaves it empty. On an event's own sign-in page
 * (`fixedEvent`) the event is set and its field is hidden.
 */
export function LoginForm({ next, event, fixedEvent = false }: { next?: string; event?: string; fixedEvent?: boolean }) {
  const eventInput = useRef<HTMLInputElement>(null);
  // Not in the link: fall back to what this device used last time.
  useEffect(() => {
    const input = eventInput.current;
    if (!input || input.value) return;
    try {
      input.value = localStorage.getItem(REMEMBERED_EVENT) ?? "";
    } catch {
      // Storage can be blocked; the field just stays empty.
    }
  }, []);

  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string>();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const eventSlug = String(form.get("event") ?? "").trim().toLowerCase();
    const name = String(form.get("username") ?? "").trim();
    const username = name ? signInUsername(eventSlug, name) : "";
    const password = String(form.get("password") ?? "");

    if (!username || !password) {
      setError(INVALID_CREDENTIALS);
      return;
    }

    setPending(true);
    setError(undefined);
    try {
      const { error } = await authClient.signIn.username({
        username,
        password,
        callbackURL: next ?? (eventSlug ? routes.manage(eventSlug) : routes.manageHome),
      });
      if (error) {
        setError(
          error.code === "BANNED_USER"
            ? DISABLED
            : error.status === 429
            ? TOO_MANY_ATTEMPTS
            : error.status && error.status < 500
              ? INVALID_CREDENTIALS
              : GENERIC_ERROR,
        );
        setPending(false);
        return;
      }
      try {
        if (eventSlug) localStorage.setItem(REMEMBERED_EVENT, eventSlug);
        else localStorage.removeItem(REMEMBERED_EVENT);
      } catch {
        // Not worth failing a sign-in over.
      }
      // Better Auth is now loading the callbackURL; the form stays disabled until it does.
    } catch {
      setError(GENERIC_ERROR);
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      {fixedEvent ? (
        <input ref={eventInput} type="hidden" name="event" value={event} readOnly />
      ) : (
        <Field
          id="event"
          label="Event"
          hint="Your event's address, like iya-opeke-80. Leave it empty only if you are an Admin."
          input={
            <Input
              ref={eventInput}
              id="event"
              name="event"
              type="text"
              defaultValue={event}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby="event-hint"
              disabled={pending}
              className="h-11 bg-card px-3.5"
            />
          }
        />
      )}

      <Field
        id="username"
        label="Username"
        input={
          <Input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus={Boolean(event) || fixedEvent}
            required
            disabled={pending}
            className="h-11 bg-card px-3.5"
          />
        }
      />

      <Field
        id="password"
        label="Password"
        input={
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              disabled={pending}
              className="h-11 bg-card px-3.5 pr-11"
            />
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

      <Button
        type="submit"
        size="lg"
        className="h-11 w-full text-base"
        disabled={pending}
      >
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      {fixedEvent && event && (
        <p className="text-center text-sm">
          <Link href={routes.forgotPassword(event)} className="text-primary underline underline-offset-2">
            Forgot your password?
          </Link>
        </p>
      )}
    </form>
  );
}
