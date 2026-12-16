import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";

import { cancelInviteAction, resendInviteAction, sendInviteAction } from "@/lib/actions/admin";
import { upsertAdmin } from "@/lib/admin-account";
import { auth } from "@/lib/auth";
import { cancelInvite, createInvite, findUsableInvite, hashToken, inviteState, listInvites, resendInvite } from "@/lib/invites";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { signInUsername } from "@/lib/validation/account";
import { accepted, fakeEmailClient, rejected } from "./fake-email";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Invites (stage 7b): the platform Admin invites someone by email; the link
// works once, for 14 days, and only its hash is stored.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const PLATFORM = { username: "tin_platform", password: "platform password 1" };
const SLUG = "test-invites";
const tokenOf = (link: string) => new URL(link).searchParams.get("invite")!;

describe("invites", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let admin: Headers;
  let owner: Headers;
  before(async () => {
    await prisma.organiserInvite.deleteMany({ where: { email: { endsWith: "@invites.test" } } });
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await upsertAdmin(prisma, PLATFORM);
    const event = await createTestEvent(SLUG);
    await insertStaffAccount(prisma, event, { username: "owner", password: "owner password 1" }, EVENT_ROLE.OWNER);
    const sign = async (username: string, password: string) =>
      new Headers({ cookie: (await auth.api.signInUsername({ body: { username, password }, returnHeaders: true })).headers.getSetCookie().map((l) => l.split(";")[0]).join("; ") });
    admin = await sign(PLATFORM.username, PLATFORM.password);
    owner = await sign(signInUsername(SLUG, "owner"), "owner password 1");
    mock.method(console, "error", () => {});
  });
  after(async () => {
    mock.restoreAll();
    await prisma.organiserInvite.deleteMany({ where: { email: { endsWith: "@invites.test" } } });
    await deleteTestEvent(SLUG);
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await prisma.$disconnect();
  });

  it("emails a link on the site's own address, and keeps only the token's hash", async () => {
    const { client, calls } = fakeEmailClient(accepted("invite-1"));
    const { invite, url: link, emailed } = await createInvite("  Ada@Invites.TEST ", null, { client });
    assert.equal(emailed, true);
    assert.equal(invite.email, "ada@invites.test");
    assert.match(link, /^https:\/\/invite\.example\.test\/signup\?invite=[A-Za-z0-9_-]{43}$/);
    const token = tokenOf(link);
    assert.equal(invite.tokenHash, hashToken(token));
    assert.ok(!JSON.stringify(await prisma.organiserInvite.findUniqueOrThrow({ where: { id: invite.id } })).includes(token), "the token itself isn't stored");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].payload.to, "ada@invites.test");
    for (const body of [calls[0].payload.text, calls[0].payload.html]) assert.ok(body.includes(link), "the email carries the link");
    assert.equal(Math.round((invite.expiresAt.getTime() - invite.sentAt.getTime()) / 86400000), 14);
  });

  it("is still made when the email can't be sent, so the Admin can pass the link on", async () => {
    const { client } = fakeEmailClient(rejected(422, "validation_error"));
    const { invite, emailed, url: link } = await createInvite("bounce@invites.test", null, { client });
    assert.equal(emailed, false);
    assert.ok(await findUsableInvite(tokenOf(link)));
    assert.equal(invite.usedAt, null);
  });

  it("opens only while unused, uncancelled and not expired; anything else gets nothing", async () => {
    const { url: link, invite } = await createInvite("states@invites.test", null, { client: fakeEmailClient().client });
    const token = tokenOf(link);
    assert.ok(await findUsableInvite(token));
    for (const bad of ["", "short", "x".repeat(43), token.slice(0, 42), null, 3, [token]]) assert.equal(await findUsableInvite(bad), null, String(bad));
    await prisma.organiserInvite.update({ where: { id: invite.id }, data: { sentAt: new Date(Date.now() - 20 * 86400000), expiresAt: new Date(Date.now() - 1000) } });
    assert.equal(await findUsableInvite(token), null, "expired");
    assert.equal(inviteState(await prisma.organiserInvite.findUniqueOrThrow({ where: { id: invite.id } })), "expired");
  });

  it("sends a new link again (the old one stops working), even after it ran out", async () => {
    const { url: first, invite } = await createInvite("again@invites.test", null, { client: fakeEmailClient().client });
    await prisma.organiserInvite.update({ where: { id: invite.id }, data: { sentAt: new Date(Date.now() - 20 * 86400000), expiresAt: new Date(Date.now() - 1000) } });
    const again = await resendInvite(invite.id, { client: fakeEmailClient().client });
    assert.ok(again);
    assert.notEqual(again.url, first);
    assert.equal(await findUsableInvite(tokenOf(first)), null, "the old link is dead");
    assert.ok(await findUsableInvite(tokenOf(again.url)), "the new one works");
    assert.equal(inviteState(again.invite), "pending");
  });

  it("cancels an unused invite, and won't resend or cancel it again", async () => {
    const { url: link, invite } = await createInvite("cancel@invites.test", null, { client: fakeEmailClient().client });
    assert.equal(await cancelInvite(invite.id), true);
    assert.equal(await findUsableInvite(tokenOf(link)), null);
    assert.equal(await cancelInvite(invite.id), false);
    assert.equal(await resendInvite(invite.id), null);
    const row = (await listInvites()).find((i) => i.id === invite.id)!;
    assert.equal(row.state, "cancelled");
  });

  describe("the Admin's actions", () => {
    it("are the platform Admin's alone: an owner or signed-out visitor makes, resends and cancels nothing", async () => {
      const before = await prisma.organiserInvite.count();
      const { invite } = await createInvite("target@invites.test", null, { client: fakeEmailClient().client });
      for (const who of [owner, null]) {
        assert.equal((await asPerson(who, () => sendInviteAction("sneak@invites.test"))).ok, false);
        assert.equal((await asPerson(who, () => resendInviteAction(invite.id))).ok, false);
        assert.equal((await asPerson(who, () => cancelInviteAction(invite.id))).ok, false);
      }
      assert.equal(await prisma.organiserInvite.count(), before + 1, "only the one made here");
      assert.equal((await prisma.organiserInvite.findUniqueOrThrow({ where: { id: invite.id } })).cancelledAt, null);
    });

    it("send an invite, recording who sent it and returning the link (the email can't go in tests)", async () => {
      const result = await asPerson(admin, () => sendInviteAction(" New@Invites.test "));
      assert.ok(result.ok && "url" in result);
      assert.equal(result.emailed, false, "no email key in tests, so it says so");
      assert.match(result.message, /couldn't be sent/);
      const made = await findUsableInvite(tokenOf(result.url));
      assert.equal(made?.email, "new@invites.test");
      const adminId = (await prisma.user.findUniqueOrThrow({ where: { username: PLATFORM.username } })).id;
      assert.equal(made?.sentById, adminId);
      for (const bad of ["not-an-email", "", 7, null]) assert.equal((await asPerson(admin, () => sendInviteAction(bad))).ok, false, String(bad));
    });

    it("won't make a second working link for an address that already has one", async () => {
      await createInvite("once@invites.test", null, { client: fakeEmailClient().client });
      const again = await asPerson(admin, () => sendInviteAction("ONCE@invites.test"));
      assert.equal(again.ok, false);
      assert.match(again.message, /already has an invite that works/);
      assert.equal(await prisma.organiserInvite.count({ where: { email: "once@invites.test" } }), 1);
    });

    it("stop working for an Admin who has been disabled, even with a session from before", async () => {
      const adminId = (await prisma.user.findUniqueOrThrow({ where: { username: PLATFORM.username } })).id;
      await prisma.user.update({ where: { id: adminId }, data: { banned: true } });
      try {
        assert.equal((await asPerson(admin, () => sendInviteAction("disabled@invites.test"))).ok, false);
        assert.equal(await prisma.organiserInvite.count({ where: { email: "disabled@invites.test" } }), 0);
      } finally {
        await prisma.user.update({ where: { id: adminId }, data: { banned: false } });
      }
    });

    it("resend and cancel only real, unused invites", async () => {
      const { invite } = await createInvite("acted@invites.test", null, { client: fakeEmailClient().client });
      assert.equal((await asPerson(admin, () => resendInviteAction(invite.id))).ok, true);
      assert.equal((await asPerson(admin, () => cancelInviteAction(invite.id))).ok, true);
      assert.equal((await asPerson(admin, () => cancelInviteAction(invite.id))).ok, false);
      assert.equal((await asPerson(admin, () => resendInviteAction(invite.id))).ok, false);
      for (const bad of ["nope", "00000000-0000-4000-8000-0000000000ff"]) assert.equal((await asPerson(admin, () => cancelInviteAction(bad))).ok, false);
    });
  });

  it("keeps the table's rules in the database: lowercase email, a hash's shape, used or cancelled but not both", async () => {
    const { invite } = await createInvite("rules@invites.test", null, { client: fakeEmailClient().client });
    await assert.rejects(prisma.organiserInvite.update({ where: { id: invite.id }, data: { email: "Rules@invites.test" } }), /organiser_invites_email_shape/);
    await assert.rejects(prisma.organiserInvite.update({ where: { id: invite.id }, data: { tokenHash: "plain-token" } }), /organiser_invites_token_hash_shape/);
    await assert.rejects(
      prisma.organiserInvite.update({ where: { id: invite.id }, data: { usedAt: new Date(), cancelledAt: new Date() } }),
      /organiser_invites_used_or_cancelled/,
    );
    const event = await prisma.event.findUniqueOrThrow({ where: { slug: SLUG } });
    await assert.rejects(prisma.organiserInvite.update({ where: { id: invite.id }, data: { eventId: event.id } }), /organiser_invites_event_when_used/);
    await assert.rejects(prisma.organiserInvite.update({ where: { id: invite.id }, data: { expiresAt: invite.sentAt } }), /organiser_invites_expiry_after_sending/);
  });
});
