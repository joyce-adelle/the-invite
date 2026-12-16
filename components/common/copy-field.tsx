"use client";

import { useSyncExternalStore, useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

const noSubscribe = () => () => {};

/** A link shown in full (a path gets this site's address in front), with a button that copies it. */
export function CopyField({
  id,
  label,
  path,
  value: given,
  hint,
}: {
  id: string;
  label: string;
  /** A path on this site; this site's address goes in front. */
  path: string;
  /** Or the exact text to show and copy (a path is then ignored). */
  value?: string;
  hint?: string;
}) {
  const [copied, setCopied] = useState(false);
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const value = given ?? `${origin}${path}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the link is selectable on the page.
      document.getElementById(id)?.focus();
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          className="h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3.5 font-mono text-sm"
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <Button type="button" variant="outline" className="h-11 shrink-0" onClick={copy} aria-label={`Copy the ${label.toLowerCase()}`}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </Button>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
