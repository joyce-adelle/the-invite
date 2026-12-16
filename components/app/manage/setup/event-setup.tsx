import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, FileDown } from "lucide-react";

import { DesignChooser } from "@/components/app/manage/design-chooser";
import { EventDetailsForm } from "@/components/app/manage/event-details-form";
import { CardLookForm } from "@/components/app/manage/setup/card-look-form";
import { PublishPanel } from "@/components/app/manage/setup/publish-panel";
import { TablesForm } from "@/components/app/manage/setup/tables-form";
import { CopyField } from "@/components/common/copy-field";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { cardLook, DESIGNS, frontLineText, getDesign } from "@/config/designs";
import { getHosts } from "@/lib/data/hosts";
import { eventAllowsWrites } from "@/lib/event-access";
import { formatDateTime } from "@/lib/format-date";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { requireEventRole } from "@/lib/session";
import { cn } from "@/lib/utils";

export const SETUP_STEPS = [
  { key: "details", title: "Details" },
  { key: "design", title: "Design" },
  { key: "card", title: "Your card" },
  { key: "tables", title: "Tables" },
  { key: "publish", title: "Publish" },
] as const;
type StepKey = (typeof SETUP_STEPS)[number]["key"];

/** Every time zone the runtime knows, plus the event's own if the list leaves it out (such as UTC). */
function timeZonesWith(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes(current) ? zones : [current, ...zones];
}

/**
 * Setting up an event, one step at a time, for its owner (and the Admin). Each
 * step saves on its own; Back and Next only move between them. The same forms
 * as Settings, so nothing here can do more than settings can.
 */
export async function EventSetup({
  params,
  searchParams,
}: {
  params: PageProps<"/manage/[slug]/setup">["params"];
  searchParams: PageProps<"/manage/[slug]/setup">["searchParams"];
}) {
  const { slug } = await params;
  const { user, event } = await requireEventRole(slug, EVENT_ROLE.OWNER);
  const query = await searchParams;
  const wanted = query.step;
  const welcome = query.welcome === "1";
  const index = Math.max(0, SETUP_STEPS.findIndex((s) => s.key === wanted));
  const step: StepKey = SETUP_STEPS[index].key;
  const canWrite = eventAllowsWrites(event, user);
  const design = getDesign(event.designKey).design;
  const look = cardLook(design, event.cardColourKey);
  const prev = SETUP_STEPS[index - 1];
  const next = SETUP_STEPS[index + 1];

  return (
    <div className="space-y-8">
      <PageHeader
        title={event.status === "DRAFT" ? "Set up your event" : "Your event"}
        description={
          event.status === "DRAFT"
            ? "A few steps, saved as you go. Guests can't see the event until it is published."
            : event.status === "ARCHIVED"
              ? "This event has ended, so nothing here can be changed."
              : "Your event is live. You can still change these here or in Settings."
        }
      />

      {welcome && (
        <section aria-labelledby="welcome" className="max-w-2xl space-y-4 rounded-2xl border border-gold/40 bg-secondary/60 p-5">
          <h2 id="welcome" className="font-display text-xl text-primary">
            Welcome! {event.name} is ready to set up
          </h2>
          <p className="text-sm">
            <span className="font-medium">Save your sign-in link now.</span> You and your staff sign in to this event with it, and nowhere
            else asks for the event. Bookmark it or keep it somewhere safe.
          </p>
          <CopyField id="signin-link" label="Sign-in link" path={routes.login({ event: slug })} />
          <CopyField id="guest-link" label="Guest link" path={routes.event(slug)} hint="Share this with your guests once the event is published." />
        </section>
      )}

      <nav aria-label="Steps">
        <ol className="flex flex-wrap gap-2">
          {SETUP_STEPS.map((s, i) => (
            <li key={s.key}>
              <Link
                href={routes.manageSetup(slug, s.key)}
                aria-current={s.key === step ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors",
                  s.key === step ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/50",
                )}
              >
                <span className="font-medium tabular-nums">{i < index ? <Check className="size-3.5" aria-hidden /> : i + 1}</span>
                {s.title}
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      <section aria-labelledby="step-title" className="space-y-5">
        <h2 id="step-title" className="text-lg font-semibold">
          {index + 1}. {SETUP_STEPS[index].title}
        </h2>

        {step === "details" && (
          <EventDetailsForm
            initial={{ name: event.name, timeZone: event.timeZone, venue: event.venue ?? "", colourOfTheDay: event.colourOfTheDay ?? "" }}
            timeZones={timeZonesWith(event.timeZone)}
            canWrite={canWrite}
          />
        )}

        {step === "design" && (
          <DesignChooser
            designs={DESIGNS.map(({ key, name, description }) => ({ key, name, description }))}
            current={getDesign(event.designKey).key}
            canWrite={canWrite}
          />
        )}

        {step === "card" &&
          (design.front || design.palette ? (
            <CardLookForm
              lines={(design.front?.lines ?? []).map((line) => ({
                key: line.key,
                label: line.label,
                max: line.max,
                placeholder: frontLineText({ ...line, uppercase: false }, null, event.name),
                uppercase: line.uppercase,
              }))}
              colours={(design.palette ?? []).map(({ key, name, color }) => ({ key, name, color }))}
              fixedWords={(design.front?.fixed ?? []).map((f) => f.text)}
              paper={design.paper ?? "#ffffff"}
              defaultColour={cardLook(design, null).color}
              initial={{ cardLine1: event.cardLine1 ?? "", cardLine2: event.cardLine2 ?? "", cardColourKey: look.colourKey ?? "" }}
              canWrite={canWrite}
            />
          ) : (
            <p className="max-w-2xl text-sm text-muted-foreground">
              {getDesign(event.designKey).name} is printed exactly as it was designed, so there is nothing to change on it. Choose
              another design for your own words and colour.
            </p>
          ))}

        {step === "tables" && <TablesForm maxTables={event.maxTables} seatsPerTable={event.seatsPerTable} canWrite={canWrite} />}

        {step === "publish" && (
          <PublishStep slug={slug} event={event} canWrite={canWrite} hostCount={(await getHosts(event.id)).length} />
        )}

        {step !== "publish" && (
          <a href={routes.manageSampleCard(slug)} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")}>
            <FileDown aria-hidden /> Download a sample card
          </a>
        )}
      </section>

      <div className="flex items-center justify-between border-t pt-4">
        {prev ? (
          <Link href={routes.manageSetup(slug, prev.key)} className={cn(buttonVariants({ variant: "outline" }))}>
            <ArrowLeft aria-hidden /> {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={routes.manageSetup(slug, next.key)} className={cn(buttonVariants())}>
            {next.title} <ArrowRight aria-hidden />
          </Link>
        ) : (
          <Link href={routes.manage(slug)} className={cn(buttonVariants({ variant: "outline" }))}>
            Go to the dashboard <ArrowRight aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}

type SetupEvent = Awaited<ReturnType<typeof requireEventRole>>["event"];

function PublishStep({ slug, event, canWrite, hostCount }: { slug: string; event: SetupEvent; canWrite: boolean; hostCount: number }) {
  const checks = [
    { done: Boolean(event.venue), label: "A venue, printed on every card", step: "details" },
    { done: hostCount > 0, label: "At least one host, so guests have a link to ask for an invitation", href: routes.manageHosts(slug) },
  ];
  return (
    <div className="space-y-6">
      <ul className="space-y-2 text-sm">
        {checks.map((c) => (
          <li key={c.label} className="flex items-start gap-2">
            <span className={cn("mt-0.5 flex size-4 items-center justify-center rounded-full border", c.done ? "border-success bg-success/15" : "border-muted-foreground/40")}>
              {c.done && <Check className="size-3" aria-hidden />}
            </span>
            <span>
              {c.label}
              {!c.done && (
                <>
                  {" "}
                  <Link href={c.href ?? routes.manageSetup(slug, c.step)} className="text-primary underline underline-offset-2">
                    Add it
                  </Link>
                </>
              )}
              <span className="sr-only">{c.done ? " (done)" : " (not yet)"}</span>
            </span>
          </li>
        ))}
      </ul>
      <a href={routes.manageSampleCard(slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
        <FileDown aria-hidden /> Download a sample card
      </a>
      {event.status === "DRAFT" ? (
        <PublishPanel
          requestedAt={event.publishRequestedAt ? formatDateTime(event.publishRequestedAt, event.timeZone) : null}
          note={event.publishNote}
          canWrite={canWrite}
        />
      ) : event.status === "ARCHIVED" ? (
        <p className="text-sm">
          <span className="font-medium">This event has ended.</span> Its pages are read-only now.
        </p>
      ) : (
        <div className="max-w-xl space-y-3">
          <p className="text-sm">
            <span className="font-medium">Your event is live.</span> Share the guest link:
          </p>
          <CopyField id="setup-guest-link" label="Guest link" path={routes.event(slug)} />
        </div>
      )}
    </div>
  );
}
