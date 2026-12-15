"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useEvent } from "@/components/app/event-context";
import Field from "@/components/common/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateEventDetailsAction, type EventDetailsField } from "@/lib/actions/event-settings";
import {
  EVENT_COLOUR_MAX,
  EVENT_NAME_MAX,
  EVENT_VENUE_MAX,
  eventDetailsSchema,
} from "@/lib/validation/event";

type Details = { name: string; timeZone: string; venue: string; colourOfTheDay: string };

/** "Africa/Lagos" → region "Africa", for grouping the long list of zones. */
const regionOf = (zone: string) => (zone.includes("/") ? zone.split("/")[0] : "Other");

/**
 * The details an owner can change. Checked here for quick feedback and again
 * by the server action, which is the check that counts.
 */
export function EventDetailsForm({
  initial,
  timeZones,
  canWrite,
}: {
  initial: Details;
  timeZones: string[];
  canWrite: boolean;
}) {
  const { slug } = useEvent();
  const [values, setValues] = useState<Details>(initial);
  // What is saved, so the button knows when there is something new to save.
  const [saved, setSaved] = useState<Details>(initial);
  const [errors, setErrors] = useState<Partial<Record<EventDetailsField, string>>>({});
  const [pending, startTransition] = useTransition();

  const set = (field: EventDetailsField) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const regions = Map.groupBy(timeZones, regionOf);
  const unchanged = (Object.keys(initial) as EventDetailsField[]).every((k) => saved[k] === values[k]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = eventDetailsSchema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<EventDetailsField, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as EventDetailsField;
        if (!(field in next)) next[field] = issue.message;
      }
      setErrors(next);
      return;
    }
    startTransition(async () => {
      try {
        const result = await updateEventDetailsAction(slug, values);
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          toast.error(result.message, { duration: 8000 });
          return;
        }
        // Show what was stored (spacing tidied, empty fields empty).
        const stored: Details = {
          name: parsed.data.name,
          timeZone: parsed.data.timeZone,
          venue: parsed.data.venue ?? "",
          colourOfTheDay: parsed.data.colourOfTheDay ?? "",
        };
        setValues(stored);
        setSaved(stored);
        toast.success(result.message);
      } catch {
        toast.error("We couldn't reach the server. Check your connection and try again.", { duration: 8000 });
      }
    });
  }

  const disabled = pending || !canWrite;

  return (
    <form noValidate onSubmit={submit} className="space-y-5" aria-label="Event details">
      <Field
        id="event-name"
        label="Event name"
        error={errors.name}
        input={
          <Input
            id="event-name"
            value={values.name}
            maxLength={EVENT_NAME_MAX + 20}
            onChange={(e) => set("name")(e.target.value)}
            aria-invalid={Boolean(errors.name)}
            disabled={disabled}
            autoComplete="off"
          />
        }
      />
      <Field
        id="event-venue"
        label="Venue"
        error={errors.venue}
        hint="Printed on every access card under “Location”, on up to two lines. Leave it empty to leave it off the card."
        input={
          <Input
            id="event-venue"
            value={values.venue}
            maxLength={EVENT_VENUE_MAX + 20}
            onChange={(e) => set("venue")(e.target.value)}
            aria-invalid={Boolean(errors.venue)}
            disabled={disabled}
            autoComplete="off"
          />
        }
      />
      <Field
        id="event-colour"
        label="Colour of the day"
        error={errors.colourOfTheDay}
        hint="Printed on the card under “Colour of the day”. Leave it empty to leave it off the card."
        input={
          <Input
            id="event-colour"
            value={values.colourOfTheDay}
            maxLength={EVENT_COLOUR_MAX + 20}
            onChange={(e) => set("colourOfTheDay")(e.target.value)}
            aria-invalid={Boolean(errors.colourOfTheDay)}
            disabled={disabled}
            autoComplete="off"
          />
        }
      />
      <Field
        id="event-time-zone"
        label="Time zone"
        error={errors.timeZone}
        hint="Dates and times in the manage pages and on the door pages are shown in this zone."
        input={
          <select
            id="event-time-zone"
            value={values.timeZone}
            onChange={(e) => set("timeZone")(e.target.value)}
            disabled={disabled}
            className="h-9 w-full rounded-md border border-input bg-transparent px-2.5 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
          >
            {[...regions].map(([region, zones]) => (
              <optgroup key={region} label={region}>
                {zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        }
      />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={disabled || unchanged}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save details
        </Button>
        {!canWrite && <p className="text-sm text-muted-foreground">This event can&apos;t be changed right now.</p>}
      </div>
    </form>
  );
}
