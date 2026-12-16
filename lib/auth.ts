import "server-only";

import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  SIGN_IN_USERNAME_MAX_LENGTH,
  SIGN_IN_USERNAME_PATTERN,
} from "@/lib/validation/account";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/lib/prisma";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { admin, username } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";
import { PLATFORM_ROLE } from "@/lib/roles";

// Sign-in with Better Auth: username and password, stored in Postgres through
// the Prisma adapter (users, sessions, accounts and verifications, see
// prisma/schema.prisma).
//
// `users.role`, kept by Better Auth's admin plugin, is the PLATFORM role only
// (lib/roles.ts): super_admin, made only by the seed from ADMIN_USERNAME /
// ADMIN_PASSWORD, or user. What someone may do in an event is a row in
// event_members (lib/event-access.ts), so Better Auth's admin API is for the
// platform super admin alone. An event's own staff accounts are managed by the
// app itself (lib/staff-accounts.ts), scoped to that event, and never through
// it: one event's manager must not be able to reach another event's accounts.
//
// A staff account's username is "<event slug>:<name>", so two events can each
// have a "door1"; platform accounts have a plain one.
// Better Auth's own sign-up is disabled: signing up makes an event and its owner
// (lib/sign-up.ts), with the rows written by the app. Sessions live in the database, so signing out, or an
// account being disabled (`banned`, which also deletes its sessions), ends them
// at once.

// What each platform role may do through Better Auth's own admin APIs: a super
// admin the plugin's full set, everyone else none of it.
const ac = createAccessControl(defaultStatements);
const roles = {
  [PLATFORM_ROLE.SUPER_ADMIN]: ac.newRole(adminAc.statements),
  [PLATFORM_ROLE.USER]: ac.newRole({ user: [], session: [] }),
};

export const auth = betterAuth({
  appName: "TheInvite",
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: MAX_PASSWORD_LENGTH,
  },

  plugins: [
    username({
      // "<event slug>:<name>" as well as a plain name.
      usernameValidator: (value) => SIGN_IN_USERNAME_PATTERN.test(value),
      maxUsernameLength: SIGN_IN_USERNAME_MAX_LENGTH,
    }),
    admin({
      ac,
      roles,
      adminRoles: [PLATFORM_ROLE.SUPER_ADMIN],
      // Least privilege: an account made without a role has no platform powers.
      defaultRole: PLATFORM_ROLE.USER,
      bannedUserMessage: "This account has been disabled. Please ask an event manager.",
    }),
    // Must stay last so it can forward Set-Cookie headers from server actions.
    nextCookies(),
  ],
});
