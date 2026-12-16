import { isDesignKey } from "@/config/designs";
import { createAccessCardPdf } from "@/lib/access-card";
import { checkInUrl } from "@/lib/check-in/check-in";
import { EVENT_ROLE } from "@/lib/roles";
import { getEventAccess } from "@/lib/session";

/**
 * A sample access card for this event: "Sample Guest" at table 1 with the
 * event's real venue and colour, so an owner can check how their text fits. A
 * read, so it works for an ended event too. Nothing about a real guest is in
 * it, and its QR code opens no guest's page. `?design=<key>` shows another
 * design from the library, to see it before choosing it.
 */
export async function GET(request: Request, { params }: RouteContext<"/manage/[slug]/settings/sample-card">) {
  const { slug } = await params;
  // Route handlers aren't covered by the page checks, so verify the session here.
  const access = await getEventAccess(slug, EVENT_ROLE.OWNER);
  if (!access) return Response.json({ message: "Please sign in again." }, { status: 401 });

  const wanted = new URL(request.url).searchParams.get("design");
  if (wanted !== null && !isDesignKey(wanted)) return Response.json({ message: "That design could not be found." }, { status: 404 });

  let pdf: Uint8Array;
  try {
    pdf = await createAccessCardPdf({
      id: "sample",
      name: "Sample Guest",
      hostName: "Sample Host",
      status: "APPROVED",
      tableNumber: 1,
      // Not a real code (a real one is 24 random characters), so scanning it finds nobody.
      checkInUrl: checkInUrl("SAMPLE-NOT-A-REAL-CODE"),
      venue: access.event.venue,
      colourOfTheDay: access.event.colourOfTheDay,
      designKey: wanted ?? access.event.designKey,
    });
  } catch (error) {
    console.error("Generating the sample card failed", error);
    return Response.json({ message: "We couldn't generate the sample card. Please try again." }, { status: 500 });
  }

  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="sample-card-${access.event.slug}${wanted ? `-${wanted}` : ""}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
