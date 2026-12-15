"use client";

import { createContext, useContext } from "react";

import type { ClientEvent } from "@/lib/client-event";

// The event a page belongs to, for client components under it (buttons that
// call a server action, links to the event's other pages, dates in its time
// zone). The page checks access before it renders this, so none of it is shown
// to anyone who couldn't open the event. It is information for display and for
// naming the event in a request: the server never trusts it for authorization,
// and every action decides again who may do what in that event.

const EventContext = createContext<ClientEvent | null>(null);

export function EventProvider({ event, children }: { event: ClientEvent; children: React.ReactNode }) {
  return <EventContext.Provider value={event}>{children}</EventContext.Provider>;
}

/** The event this page belongs to. Only for components rendered inside an `EventProvider`. */
export function useEvent(): ClientEvent {
  const event = useContext(EventContext);
  if (!event) throw new Error("useEvent() was used outside an event's pages.");
  return event;
}
