import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";

import { handleInvitationRequest } from "@/lib/invitation-request";
import { prisma } from "@/lib/prisma";
import { createTestEvent, deleteTestEvent } from "./test-event";

// What a guest sees after sending a request: a saved request and a name that
// is already registered each go to a page of their own, and everything else
// stays on the form. Own host (id "test-redirect"), removed afterwards, so
// only against a local database.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const EVENT_SLUG = "test-request-redirects";
let EVENT = "";

const HOST_ID = "test-redirect";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const submit = (values: Record<string, string>) => handleInvitationRequest(EVENT_SLUG, form(values));

describe("where a request leads", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  const removeFixtures = () => deleteTestEvent(EVENT_SLUG);

  before(async () => {
    EVENT = (await createTestEvent(EVENT_SLUG)).id;
    await prisma.host.create({
      data: { id: HOST_ID,
        eventId: EVENT,
        slug: HOST_ID, name: "Redirect Family", capacity: 1, tables: { create: [{ number: 9401, capacity: 1 }] } },
    });
  });
  beforeEach(() => {
    mock.method(console, "error", () => {});
  });
  afterEach(() => mock.restoreAll());
  after(async () => {
    await removeFixtures();
    await prisma.$disconnect();
  });

  it("sends a saved request to the received page", async () => {
    assert.deepEqual(await submit({ name: "Zzredirect Ada", email: "ada@redirect-test.invalid", hostSlug: HOST_ID }), {
      goto: { eventSlug: EVENT_SLUG, hostSlug: HOST_ID, page: "received" },
    });
    assert.equal(await prisma.guest.count({ where: { invitedBy: HOST_ID } }), 1);
  });

  it("sends a name that is already registered to the help page, keeping the form behind it", async () => {
    assert.deepEqual(await submit({ name: "zzredirect  ADA", email: "other@redirect-test.invalid", hostSlug: HOST_ID }), {
      goto: { eventSlug: EVENT_SLUG, hostSlug: HOST_ID, page: "help" },
    });
    assert.equal(await prisma.guest.count({ where: { invitedBy: HOST_ID } }), 1, "no second guest is made");
  });

  it("keeps a host with no invitations left on the form, which shows that instead", async () => {
    await prisma.host.update({ where: { id: HOST_ID }, data: { capacity: 1 } });
    await prisma.guest.update({
      where: { eventId_normalizedName: { eventId: EVENT, normalizedName: "zzredirectada" } },
      data: { status: "APPROVED", tableNumber: 9401, approvedAt: new Date() },
    });
    const outcome = await submit({ name: "Zzredirect Cy", email: "cy@redirect-test.invalid", hostSlug: HOST_ID });
    assert.ok("state" in outcome && outcome.state.hostFull);
  });

  it("keeps invalid input on the form, with the field errors", async () => {
    const outcome = await submit({ name: "", email: "nope", hostSlug: HOST_ID });
    assert.ok("state" in outcome);
    assert.ok(outcome.state.fieldErrors?.name && outcome.state.fieldErrors?.email);
  });

  it("keeps an unknown host on the form with a message", async () => {
    const outcome = await submit({ name: "Zzredirect Bo", email: "bo@redirect-test.invalid", hostSlug: "no-such-host" });
    assert.ok("state" in outcome);
    assert.ok(outcome.state.message);
  });
});

describe("the pages after a request", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("have a Back link, and no other way back", () => {
    assert.match(read("components/app/invitation/result-page.tsx"), /<BackLink href=\{routes\.event\(slug\)\}>Back<\/BackLink>/);
    assert.doesNotMatch(read("components/app/invitation/request-confirmation.tsx"), /Back to the start/);
    for (const page of ["received", "help"]) {
      assert.match(read(`app/e/[slug]/(guest)/invite/[hostSlug]/${page}/page.tsx`), /<ResultPage params=\{params\}>/);
    }
  });

  it("keep the guest's details out of the address: the action only uses the event, the host and the page", () => {
    const action = read("lib/actions/invitation.ts");
    assert.match(action, /redirect\(routes\.invite\(eventSlug, hostSlug, page\)/);
    assert.doesNotMatch(action, /redirect\([^)]*(email|name)/);
  });
});
