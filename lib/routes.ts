// Every address in the app, in one place, so pages and components never build
// one by hand. An event's pages live under its address (slug): the public ones
// at /e/<slug>, the people who run it at /manage/<slug>, door staff at /check-in/event/<slug>.
// (/admin is kept for the platform Admin area, built later.)
// A guest's QR code is the one address without an event: /check-in/<token>.
// No server imports here, so client components can use it.

const enc = encodeURIComponent;

export const routes = {
  home: "/",

  // Public pages: what a guest sees.
  event: (slug: string) => `/e/${slug}`,
  invite: (slug: string, hostSlug: string, page?: "received" | "help") =>
    `/e/${slug}/invite/${hostSlug}${page ? `/${page}` : ""}`,

  /** Staff sign-in. `event` fills in the event field; `next` is where to go after (a check-in address only). */
  login: ({ event, next }: { event?: string; next?: string } = {}) => {
    const query = new URLSearchParams();
    if (event) query.set("event", event);
    if (next) query.set("next", next);
    const search = query.toString();
    return search ? `/login?${search}` : "/login";
  },

  // Managing an event: everything under /manage/<slug>.
  manageHome: "/manage",
  manage: (slug: string) => `/manage/${slug}`,
  manageSupport: (slug: string) => `/manage/${slug}/support`,
  manageHosts: (slug: string) => `/manage/${slug}/hosts`,
  manageHost: (slug: string, hostId: string) => `/manage/${slug}/hosts/${enc(hostId)}`,
  manageAccounts: (slug: string) => `/manage/${slug}/accounts`,
  manageSettings: (slug: string) => `/manage/${slug}/settings`,
  manageSampleCard: (slug: string, design?: string) =>
    `/manage/${slug}/settings/sample-card${design ? `?design=${encodeURIComponent(design)}` : ""}`,
  manageAllCards: (slug: string, hostId?: string) =>
    `/manage/${slug}/cards${hostId ? `?host=${enc(hostId)}` : ""}`,
  manageGuestCard: (slug: string, guestId: string) => `/manage/${slug}/guests/${guestId}/access-card`,

  // The door.
  checkInHome: "/check-in",
  checkIn: (slug: string) => `/check-in/event/${slug}`,
  checkInPrinted: (slug: string) => `/check-in/event/${slug}/printed`,
  checkInProgress: (slug: string) => `/check-in/event/${slug}/progress`,
} as const;
