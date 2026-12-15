// The parts of an event that pages hand to client components (see
// components/app/event-context.tsx). A plain module on purpose: the helper runs
// on the server, and a server component can't call a function that lives in a
// "use client" file. No server imports, so client code may use the type.

export type ClientEvent = {
  slug: string;
  name: string;
  timeZone: string;
  /** Cards are emailed to guests automatically. Off: managers download them and share them. */
  emailEnabled: boolean;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
};

/** Just the fields client components may have: nothing else about the event leaves the server. */
export function toClientEvent(event: ClientEvent): ClientEvent {
  const { slug, name, timeZone, emailEnabled, status } = event;
  return { slug, name, timeZone, emailEnabled, status };
}
