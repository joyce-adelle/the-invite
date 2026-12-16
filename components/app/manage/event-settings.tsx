import Link from "next/link";
import { ArrowLeft, FileDown } from "lucide-react";

import { DesignChooser } from "@/components/app/manage/design-chooser";
import { CardLookForm } from "@/components/app/manage/setup/card-look-form";
import { EventDetailsForm } from "@/components/app/manage/event-details-form";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cardLook, DESIGNS, frontLineText, getDesign } from "@/config/designs";
import { eventAllowsWrites } from "@/lib/event-access";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { requireEventRole } from "@/lib/session";
import { cn } from "@/lib/utils";

const STATUS_LABEL = { DRAFT: "Draft", PUBLISHED: "Live", ARCHIVED: "Ended" } as const;

/** Every time zone the runtime knows, plus the event's own if it is one the list leaves out (such as UTC). */
function timeZonesWith(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes(current) ? zones : [current, ...zones];
}

/**
 * An event's details, for its owners (a manager is sent back to the
 * dashboard by `requireEventRole`). What an owner may change is the form; the
 * rest is shown so they know it, with who changes it.
 */
export async function EventSettings({ params }: { params: PageProps<"/manage/[slug]/settings">["params"] }) {
  const { slug } = await params;
  const { user, event } = await requireEventRole(slug, EVENT_ROLE.OWNER);

  return (
    <div className="space-y-10">
      <PageHeader
        title="Event settings"
        description="What guests and staff see about your event, and what is printed on every access card."
        actions={
          <Link href={routes.manage(slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            <ArrowLeft aria-hidden /> Dashboard
          </Link>
        }
      />

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="details" className="space-y-4">
          <h2 id="details" className="text-lg font-semibold">
            Details
          </h2>
          <EventDetailsForm
            initial={{
              name: event.name,
              timeZone: event.timeZone,
              venue: event.venue ?? "",
              colourOfTheDay: event.colourOfTheDay ?? "",
            }}
            timeZones={timeZonesWith(event.timeZone)}
            canWrite={eventAllowsWrites(event, user)}
          />
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <a href={routes.manageSampleCard(slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              <FileDown aria-hidden /> Download a sample card
            </a>
            <p className="text-sm text-muted-foreground">
              A card for “Sample Guest” with the details you have saved. Check a long venue fits before guests get theirs.
            </p>
          </div>
        </section>

        <section aria-labelledby="design" className="space-y-4 lg:col-start-1">
          <h2 id="design" className="text-lg font-semibold">
            Card design
          </h2>
          <p className="text-sm text-muted-foreground">
            The look of every access card. Changing it only affects cards made from now on: a card already emailed stays as
            it was until you send it again or download it again.
          </p>
          <DesignChooser
            designs={DESIGNS.map(({ key, name, description }) => ({ key, name, description }))}
            current={getDesign(event.designKey).key}
            canWrite={eventAllowsWrites(event, user)}
          />
        </section>

        {(() => {
          const design = getDesign(event.designKey).design;
          if (!design.front && !design.palette) return null;
          return (
            <section aria-labelledby="card-look" className="space-y-4 lg:col-start-1">
              <h2 id="card-look" className="text-lg font-semibold">
                Your card
              </h2>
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
                initial={{
                  cardLine1: event.cardLine1 ?? "",
                  cardLine2: event.cardLine2 ?? "",
                  cardColourKey: cardLook(design, event.cardColourKey).colourKey ?? "",
                }}
                canWrite={eventAllowsWrites(event, user)}
              />
            </section>
          );
        })()}

        <section aria-labelledby="fixed" className="space-y-4 lg:col-start-2 lg:row-start-1">
          <h2 id="fixed" className="text-lg font-semibold">
            Set for you
          </h2>
          <dl className="space-y-4 rounded-xl border bg-card/90 p-4 text-sm shadow-xs">
            <div>
              <dt className="text-muted-foreground">Guest address</dt>
              <dd className="mt-0.5 font-medium break-all">{routes.event(event.slug)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-0.5">
                <Badge variant={event.status === "PUBLISHED" ? "success" : "outline"}>{STATUS_LABEL[event.status]}</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Access cards</dt>
              <dd className="mt-0.5 font-medium">
                {event.emailEnabled ? "Emailed to guests" : "Downloaded and shared by you"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Tables</dt>
              <dd className="mt-0.5 font-medium">
                {event.maxTables} × {event.seatsPerTable} seats{" "}
                <Link href={routes.manageHosts(slug)} className="font-normal text-primary underline underline-offset-2">
                  Change
                </Link>
              </dd>
            </div>
          </dl>
          <p className="text-sm text-muted-foreground">
            The address, status and whether cards are emailed are set by the platform Admin. Ask them to change one.
          </p>
        </section>
      </div>
    </div>
  );
}
