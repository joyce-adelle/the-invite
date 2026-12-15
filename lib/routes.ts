// Every address in the app, in one place, so pages and components never build
// one by hand. An event's pages live under its address (slug): the public ones
// at /e/<slug>, admin at /admin/<slug>, door staff at /check-in/event/<slug>.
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
    return search ? `/admin/login?${search}` : "/admin/login";
  },

  // Admin: everything under /admin/<slug>.
  adminHome: "/admin",
  admin: (slug: string) => `/admin/${slug}`,
  adminSupport: (slug: string) => `/admin/${slug}/support`,
  adminHosts: (slug: string) => `/admin/${slug}/hosts`,
  adminHost: (slug: string, hostId: string) => `/admin/${slug}/hosts/${enc(hostId)}`,
  adminAccounts: (slug: string) => `/admin/${slug}/accounts`,
  adminGuestCard: (slug: string, guestId: string) => `/admin/${slug}/guests/${guestId}/access-card`,

  // The door.
  checkInHome: "/check-in",
  checkIn: (slug: string) => `/check-in/event/${slug}`,
  checkInPrinted: (slug: string) => `/check-in/event/${slug}/printed`,
  checkInProgress: (slug: string) => `/check-in/event/${slug}/progress`,
} as const;
