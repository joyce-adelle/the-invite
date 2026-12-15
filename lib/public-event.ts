import "server-only";

import { cache } from "react";

import { getPublicEvent } from "@/lib/data/events";

/** The event at this address as the public sees it (a draft is "not found"), looked up once per request. */
export const findPublicEvent = cache((slug: string) => getPublicEvent(slug));
