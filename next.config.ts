import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
    agentUpgrade: "security",
  },
  cacheComponents: true,
  // The access-card template and font are read from disk at runtime, which the
  // build can't see, so list them for every admin route (cards are made by the
  // admin actions and the download route).
  outputFileTracingIncludes: {
    "/admin": ["./template/access-card-template.pdf", "./template/fonts/NotoSans-Bold-Latin.ttf"],
    "/manage/**": ["./template/access-card-template.pdf", "./template/fonts/NotoSans-Bold-Latin.ttf"],
  },
  partialPrefetching: true,
  // Links from before events had addresses, and from before "admin" meant the
  // platform's own people. Temporary (not permanent) redirects, so they can be
  // removed once nobody uses the old links. They are checked before any page,
  // which is why manage and door words such as "hosts" and "printed" can't be
  // event addresses.
  //
  // Event #1 (iya-opeke-80) had no address, so its old links gain one. Every
  // other /admin/... link is an event's manage page under its old name. Once the
  // platform Admin area exists at /admin, keep only the ones that still apply.
  async redirects() {
    const first = "iya-opeke-80";
    return [
      { source: "/invite/:path*", destination: `/e/${first}/invite/:path*`, permanent: false },
      { source: "/check-in/printed", destination: `/check-in/event/${first}/printed`, permanent: false },
      { source: "/check-in/progress", destination: `/check-in/event/${first}/progress`, permanent: false },
      { source: "/admin/login", destination: "/login", permanent: false },
      { source: "/admin/hosts/:path*", destination: `/manage/${first}/hosts/:path*`, permanent: false },
      { source: "/admin/accounts", destination: `/manage/${first}/accounts`, permanent: false },
      { source: "/admin/support", destination: `/manage/${first}/support`, permanent: false },
      { source: "/admin/guests/:id/access-card", destination: `/manage/${first}/guests/:id/access-card`, permanent: false },
      { source: "/admin/:slug/:path*", destination: "/manage/:slug/:path*", permanent: false },
      { source: "/admin", destination: "/manage", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
