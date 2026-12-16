import Module from "node:module";

// Lets a test run the app's real route handlers and server actions as a real,
// signed-in person. Outside a request, `headers()` has nothing to read, so this
// swaps it (and `revalidatePath`, which needs a request too, and `redirect` and
// `notFound`, which only work inside Next) for stand-ins that
// the test controls. Everything else, the session lookup in the database, the
// role checks and the data layer, is the app's own code.
//
// Import this file BEFORE anything from the app that uses next/headers.

let current = new Headers();
const pending: Promise<unknown>[] = [];

/** Waits for the work actions scheduled with after(). */
export async function flushAfter(): Promise<void> {
  while (pending.length > 0) await pending.shift();
}

/** Runs `fn` as the person whose sign-in cookie headers these are (none: signed out). */
export async function asPerson<T>(headers: Headers | null, fn: () => Promise<T>): Promise<T> {
  const before = current;
  current = headers ?? new Headers();
  try {
    return await fn();
  } finally {
    current = before;
  }
}

type Load = (request: string, parent: unknown, isMain: boolean) => unknown;
const internal = Module as unknown as { _load: Load };
const original = internal._load;
if (!(original as { patched?: boolean }).patched) {
  const patched: Load = function (this: unknown, request, parent, isMain) {
    // next/navigation can't be loaded outside Next's own build, so these throw what Next's do.
    if (request === "next/navigation") {
      return {
        RedirectType: { push: "push", replace: "replace" },
        redirect: (to: string, type = "replace") => {
          throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${type};${to};307;` });
        },
        notFound: () => {
          throw Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
        },
      };
    }
    const loaded = original.call(this, request, parent, isMain) as Record<string, unknown>;
    if (request === "next/headers") return { ...loaded, headers: async () => current };
    // after() runs its work once the response is sent; outside a request, straight away (tests wait for it with flushAfter).
    if (request === "next/server") return { ...loaded, after: (work: () => unknown) => void pending.push(Promise.resolve().then(work)) };
    if (request === "next/cache") return { ...loaded, revalidatePath: () => {}, revalidateTag: () => {} };
    return loaded;
  };
  (patched as { patched?: boolean }).patched = true;
  internal._load = patched;
}

/** What `redirect()` and `notFound()` throw: the place it sends to, or "not-found". */
export function destinationOf(error: unknown): string | null {
  const digest = (error as { digest?: unknown })?.digest;
  if (typeof digest !== "string") return null;
  if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2] ?? "redirect";
  if (digest.includes("404")) return "not-found";
  return null;
}

/** Runs something that should send the person elsewhere, and says where. */
export async function sentTo(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    const place = destinationOf(error);
    if (place) return place;
    throw error;
  }
  return "nowhere: it ran";
}
