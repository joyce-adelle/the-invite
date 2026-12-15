import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { afterVisitingLogin } from "@/lib/login-redirect";
import { EVENT_ROLE } from "@/lib/roles";

// Where the sign-in page sends someone who opens it while already signed in, and
// when it must show the form instead. The restricted QR page links here with the
// guest's code (?next=) and no event, because the event would give away whose
// code it is; a person signed in to a DIFFERENT event has to be able to reach the
// form from there to sign in as someone else, or they are stuck on that page.

const CODE = "/check-in/AAAAAAAAAAAAAAAAAAAAAAAA";

describe("visiting the sign-in page", () => {
  it("shows the form to anyone signed out", () => {
    for (const slug of [undefined, "ada"]) {
      for (const next of [null, CODE]) assert.equal(afterVisitingLogin({ signedIn: false, slug, next, role: null }), null);
    }
  });

  it("sends someone signed in, with no event and nowhere to go, to their events", () => {
    assert.equal(afterVisitingLogin({ signedIn: true, next: null, role: null }), "/manage");
  });

  it("shows the form to someone signed in who followed a guest's code with no event, so they can sign in as another account", () => {
    assert.equal(afterVisitingLogin({ signedIn: true, next: CODE, role: null }), null);
    assert.equal(afterVisitingLogin({ signedIn: true, slug: undefined, next: CODE, role: EVENT_ROLE.MANAGER }), null);
  });

  it("sends someone who works at the event in the link on, to the code or to their home there", () => {
    assert.equal(afterVisitingLogin({ signedIn: true, slug: "ada", next: CODE, role: EVENT_ROLE.CHECK_IN }), CODE);
    assert.equal(afterVisitingLogin({ signedIn: true, slug: "ada", next: null, role: EVENT_ROLE.CHECK_IN }), "/check-in/event/ada");
    assert.equal(afterVisitingLogin({ signedIn: true, slug: "ada", next: null, role: EVENT_ROLE.MANAGER }), "/manage/ada");
    assert.equal(afterVisitingLogin({ signedIn: true, slug: "ada", next: null, role: EVENT_ROLE.OWNER }), "/manage/ada");
  });

  it("shows the form to someone signed in who has no role at the event in the link, in case they want another account", () => {
    assert.equal(afterVisitingLogin({ signedIn: true, slug: "ada", next: null, role: null }), null);
    assert.equal(afterVisitingLogin({ signedIn: true, slug: "ada", next: CODE, role: null }), null);
  });
});
