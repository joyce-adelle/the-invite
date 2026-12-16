import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, Palette, QrCode, Send } from "lucide-react";

import { PageHeader } from "@/components/common/page-header";
import { Container } from "@/components/layout/container";
import { FloralBackdrop } from "@/components/layout/floral-backdrop";
import { buttonVariants } from "@/components/ui/button";
import { DESIGNS } from "@/config/designs";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    icon: Palette,
    title: "Set it up",
    text: "Name your event, pick a card design and make it yours: your words on the front, your colour.",
  },
  {
    icon: Send,
    title: "Share your link",
    text: "Each host (a family, a group of friends) gets a link. Guests ask for an invitation through it.",
  },
  {
    icon: ClipboardCheck,
    title: "Approve your guests",
    text: "You choose who comes and where they sit. Each guest gets an access card with their name and table.",
  },
  {
    icon: QrCode,
    title: "Welcome them in",
    text: "Your door staff scan the card's QR code on the day, and you see who has arrived.",
  },
];

/**
 * What TheInvite is, for someone who arrives at the front page: an organiser
 * looking to make an event, or a guest who lost their link (they are told to
 * open it from their message: an event's pages are never listed here).
 */
export function LandingPage() {
  return (
    <main className="relative isolate flex flex-1 flex-col overflow-hidden py-14 sm:py-20">
      <FloralBackdrop />

      <Container>
        <PageHeader
          variant="public"
          eyebrow="Invitations for your event"
          title="TheInvite"
          description="Guests ask for an invitation, you approve them, and each one gets an access card that is checked at the door. For weddings, birthdays and every celebration in between."
        />
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link href={routes.signUp} className={cn(buttonVariants({ size: "lg" }), "h-11 px-6 text-base")}>
            Create your event <ArrowRight aria-hidden />
          </Link>
          <Link href={routes.login()} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 px-6 text-base")}>
            Sign in
          </Link>
        </div>
        <p className="mt-4 text-center text-sm text-muted-foreground">Open to invited organisers while we test it.</p>
      </Container>

      <Container size="wide" className="mt-20">
        <section aria-labelledby="how-heading">
          <h2 id="how-heading" className="text-center text-xs font-medium tracking-[0.25em] text-muted-foreground uppercase">
            How it works
          </h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="rounded-2xl border border-gold/30 bg-card/90 p-5 shadow-xs">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-full bg-secondary text-olive">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="text-xs font-medium tracking-wide text-muted-foreground">Step {i + 1}</span>
                </div>
                <h3 className="mt-4 font-display text-xl text-primary">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="designs-heading" className="mt-20">
          <h2 id="designs-heading" className="text-center text-xs font-medium tracking-[0.25em] text-muted-foreground uppercase">
            Card designs
          </h2>
          <ul className="mx-auto mt-8 grid max-w-4xl gap-6 sm:grid-cols-2">
            {DESIGNS.map((design) => (
              <li key={design.key} className="overflow-hidden rounded-2xl border bg-card/90 shadow-xs">
                <Image
                  src={`/designs/${design.key}.jpg`}
                  alt={`The ${design.name} access card, with sample details`}
                  width={720}
                  height={453}
                  className="h-auto w-full"
                />
                <div className="p-4">
                  <h3 className="font-medium">{design.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{design.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </Container>

      <Container className="mt-20">
        <p className="text-center text-sm text-muted-foreground">
          Were you sent an invitation? Open the link from your message: each event has its own page.
        </p>
      </Container>
    </main>
  );
}
