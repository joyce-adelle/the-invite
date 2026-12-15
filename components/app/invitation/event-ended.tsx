import { CalendarCheck } from "lucide-react";

/** Shown instead of an event's invitation pages once it is over. There is no form: nothing can be requested. */
export function EventEnded({ name }: { name: string }) {
  return (
    <div role="status" className="flex flex-col items-center py-16 text-center">
      <div className="flex size-14 items-center justify-center rounded-full bg-secondary text-olive ring-1 ring-gold/40">
        <CalendarCheck className="size-6" aria-hidden />
      </div>
      <h1 className="mt-6 font-display text-3xl font-medium text-primary">This event has ended</h1>
      <div aria-hidden className="mt-4 h-px w-12 bg-gold" />
      <p className="mt-5 max-w-sm text-pretty text-muted-foreground">
        Thank you for celebrating {name} with us. Invitations are no longer being taken.
      </p>
    </div>
  );
}
