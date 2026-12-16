"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import Field from "@/components/common/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestResetCodeAction, resetPasswordAction } from "@/lib/actions/password-reset";
import { routes } from "@/lib/routes";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation/account";

const isRedirect = (error: unknown) => {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
};

/** Two steps: a username to send a code for, then the code and a new password. */
export function ForgotPassword({ slug }: { slug: string }) {
  const [username, setUsername] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<{ message: string; field?: "code" | "password" | "username" } | null>(null);
  const [pending, startTransition] = useTransition();

  const offline = () => setError({ message: "We couldn't reach the server. Check your connection and try again." });

  function ask(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const result = await requestResetCodeAction(slug, username.trim());
        if (!result.ok) setError({ message: result.message, field: "username" });
        else setSent(result.message);
      } catch {
        offline();
      }
    });
  }

  function reset(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const result = await resetPasswordAction(slug, username.trim(), code.trim(), password);
        setError({ message: result.message, field: result.field });
      } catch (thrown) {
        // Done: the action sends them on to their event (or to sign in).
        if (isRedirect(thrown)) throw thrown;
        offline();
      }
    });
  }

  if (!sent) {
    return (
      <form onSubmit={ask} noValidate className="space-y-6" aria-label="Ask for a code">
        <Field
          id="reset-username"
          label="Username"
          error={error?.field === "username" ? error.message : undefined}
          input={
            <Input
              id="reset-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              disabled={pending}
              className="h-11 bg-card px-3.5"
            />
          }
        />
        <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={pending || !username.trim()}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Email me a code
        </Button>
        <p className="text-center text-sm">
          <Link href={routes.login({ event: slug })} className="text-primary underline underline-offset-2">
            Back to sign in
          </Link>
        </p>
      </form>
    );
  }

  return (
    <form onSubmit={reset} noValidate className="space-y-6" aria-label="Choose a new password">
      <p role="status" className="rounded-md bg-secondary/70 px-3 py-2 text-sm">
        {sent}
      </p>
      {error && !error.field && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error.message}
        </p>
      )}
      <Field
        id="reset-code"
        label="Code"
        error={error?.field === "code" ? error.message : undefined}
        input={
          <Input
            id="reset-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            disabled={pending}
            className="h-11 bg-card px-3.5 font-mono tracking-[0.3em]"
          />
        }
      />
      <Field
        id="reset-password"
        label="New password"
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        error={error?.field === "password" ? error.message : undefined}
        input={
          <div className="relative">
            <Input
              id="reset-password"
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              disabled={pending}
              className="h-11 bg-card px-3.5 pr-11"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? "Hide password" : "Show password"}
              aria-pressed={show}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground"
            >
              {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </Button>
          </div>
        }
      />
      <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={pending || code.length !== 6 || !password}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Set new password
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        No email?{" "}
        <button type="button" className="text-primary underline underline-offset-2" onClick={() => { setSent(null); setCode(""); setError(null); }}>
          Ask again
        </button>
      </p>
    </form>
  );
}
