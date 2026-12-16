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

  /** An event's owner who forgot their password asks for a code here. */
  forgotPassword: (slug: string) => `/e/${encodeURIComponent(slug)}/forgot-password`,

  /** Signing up: making an event and its owner account, from an invite link (lib/invites.ts). */
  signUp: "/signup",

  /**
   * Sign-in. With an event, its own sign-in page (/e/<address>/login), where
   * nobody types the address; without, the general one (Admins, or someone
   * who doesn't know which event). `next` is where to go after (a check-in address only).
   */
  login: ({ event, next }: { event?: string; next?: string } = {}) => {
    const query = new URLSearchParams();
    if (next) query.set("next", next);
    const search = query.toString() ? `?${query.toString()}` : "";
    return event ? `/e/${encodeURIComponent(event)}/login${search}` : `/login${search}`;
  },

  /** The platform Admin's own pages. */
  adminHome: "/admin",
  adminEvents: (search?: string) => (search ? `/admin/events?q=${encodeURIComponent(search)}` : "/admin/events"),
  adminEvent: (id: string) => `/admin/events/${enc(id)}`,
  adminInvites: "/admin/invites",
  adminAdmins: "/admin/admins",
  adminDrafts: "/admin/drafts",

  // Managing an event: everything under /manage/<slug>.
  manageHome: "/manage",
  manage: (slug: string) => `/manage/${slug}`,
  manageSupport: (slug: string) => `/manage/${slug}/support`,
  manageHosts: (slug: string) => `/manage/${slug}/hosts`,
  manageHost: (slug: string, hostId: string) => `/manage/${slug}/hosts/${enc(hostId)}`,
  manageAccounts: (slug: string) => `/manage/${slug}/accounts`,
  manageSetup: (slug: string, step?: string) => `/manage/${slug}/setup${step ? `?step=${encodeURIComponent(step)}` : ""}`,
  /** The setup's first step, with the welcome after signing up (the links to keep). */
  manageWelcome: (slug: string) => `/manage/${slug}/setup?welcome=1`,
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
