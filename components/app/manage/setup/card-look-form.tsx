"use client";

import { useState, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useEvent } from "@/components/app/event-context";
import Field from "@/components/common/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateEventLookAction } from "@/lib/actions/event-settings";
import { cn } from "@/lib/utils";

export type LookLine = { key: "line1" | "line2"; label: string; max: number; placeholder: string; uppercase: boolean };
export type LookColour = { key: string; name: string; color: string };
type Values = { cardLine1: string; cardLine2: string; cardColourKey: string };

/**
 * The owner's words on the front of the card and its colour, for a design that
 * offers them, with a picture of the front as it will look. The real card is
 * one click away ("Download a sample card").
 */
export function CardLookForm({
  lines,
  colours,
  initial,
  canWrite,
  fixedWords,
  paper,
  defaultColour,
}: {
  lines: LookLine[];
  colours: LookColour[];
  initial: Values;
  canWrite: boolean;
  /** The front's own words (not changeable), shown in the picture. */
  fixedWords: string[];
  /** The design's paper and its own colour, for the picture. */
  paper: string;
  defaultColour: string;
}) {
  const { slug } = useEvent();
  const [values, setValues] = useState<Values>(initial);
  const [saved, setSaved] = useState<Values>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [pending, startTransition] = useTransition();
  const disabled = pending || !canWrite;
  const unchanged = (Object.keys(values) as (keyof Values)[]).every((k) => values[k] === saved[k]);
  const colour = colours.find((c) => c.key === values.cardColourKey) ?? colours[0];

  function save(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      try {
        const result = await updateEventLookAction(slug, values);
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          toast.error(result.message, { duration: 8000 });
          return;
        }
        setErrors({});
        setSaved(values);
        toast.success(result.message);
      } catch {
        toast.error("We couldn't reach the server. Check your connection and try again.", { duration: 8000 });
      }
    });
  }

  const shown = (line: LookLine) => {
    const text = values[line.key === "line1" ? "cardLine1" : "cardLine2"].trim() || line.placeholder;
    return line.uppercase ? text.toLocaleUpperCase("en") : text;
  };

  return (
    <form onSubmit={save} noValidate className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" aria-label="Your card">
      <div className="space-y-5">
        {lines.map((line) => {
          const field = line.key === "line1" ? "cardLine1" : "cardLine2";
          return (
            <Field
              key={line.key}
              id={`look-${field}`}
              label={line.label}
              error={errors[field]}
              hint={
                Array.from(line.placeholder).length > line.max && !values[field].trim()
                  ? `Your event's name is too long for the card and would be cut short. Write a shorter one here, at most ${line.max} characters.`
                  : `Leave it empty for “${line.placeholder}”. At most ${line.max} characters.`
              }
              input={
                <Input
                  id={`look-${field}`}
                  value={values[field]}
                  maxLength={line.max + 10}
                  placeholder={line.placeholder}
                  onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
                  aria-invalid={Boolean(errors[field])}
                  disabled={disabled}
                  autoComplete="off"
                />
              }
            />
          );
        })}
        {colours.length > 0 && (
          <fieldset className="space-y-2" disabled={disabled}>
            <legend className="text-sm font-medium">Colour</legend>
            <div className="flex flex-wrap gap-3">
              {colours.map((c) => {
                const selected = c.key === colour?.key;
                return (
                  <label
                    key={c.key}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/60",
                      selected && "border-primary ring-2 ring-primary/30",
                    )}
                  >
                    <input
                      type="radio"
                      name="colour"
                      value={c.key}
                      checked={selected}
                      onChange={() => setValues((v) => ({ ...v, cardColourKey: c.key }))}
                      className="sr-only"
                    />
                    <span className="size-4 rounded-full border border-black/10" style={{ backgroundColor: c.color }} aria-hidden />
                    {c.name}
                    {selected && <Check className="size-3.5" aria-hidden />}
                  </label>
                );
              })}
            </div>
            {errors.cardColourKey && (
              <p role="alert" className="text-sm text-destructive">
                {errors.cardColourKey}
              </p>
            )}
          </fieldset>
        )}
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={disabled || unchanged}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Save card
          </Button>
          {!canWrite && <p className="text-sm text-muted-foreground">This event can&apos;t be changed right now.</p>}
        </div>
      </div>

      {/* A picture of the front: the real card is drawn the same way, centred, in the chosen colour. */}
      <figure className="space-y-2">
        <div
          className="flex aspect-[242.88/153] w-full flex-col items-center justify-center gap-[4%] rounded-sm px-[8%] text-center shadow-md"
          style={{ backgroundColor: paper, border: `2px solid ${colour?.color ?? defaultColour}`, color: colour?.color ?? defaultColour }}
          aria-label="How the front of the card will look"
          role="img"
        >
          {lines.map((line) => (
            <span
              key={line.key}
              className={cn("line-clamp-2 font-bold break-words", line.key === "line1" ? "text-[0.7rem] tracking-wide sm:text-xs" : "text-lg leading-tight sm:text-2xl")}
            >
              {shown(line)}
            </span>
          ))}
          <span className="mt-[3%] h-px w-[29%]" style={{ backgroundColor: colour?.color ?? defaultColour }} />
          {fixedWords.map((words) => (
            <span key={words} className="text-[0.55rem] font-bold tracking-wide">
              {words}
            </span>
          ))}
        </div>
        <figcaption className="text-xs text-muted-foreground">A guide to the front. Download a sample card to see the real one.</figcaption>
      </figure>
    </form>
  );
}
