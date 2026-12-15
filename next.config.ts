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
    "/admin/**": ["./template/access-card-template.pdf", "./template/fonts/NotoSans-Bold-Latin.ttf"],
  },
  partialPrefetching: true,
  // Links to event #1 (iya-opeke-80) from before events had addresses. Temporary
  // (not permanent) redirects, so they can be removed once nobody uses the old
  // links. They are checked before any page, which is why admin and door words
  // such as "hosts" and "printed" can't be event addresses.
  async redirects() {
    const first = "iya-opeke-80";
    return [
      { source: "/invite/:path*", destination: `/e/${first}/invite/:path*`, permanent: false },
      { source: "/check-in/printed", destination: `/check-in/event/${first}/printed`, permanent: false },
      { source: "/check-in/progress", destination: `/check-in/event/${first}/progress`, permanent: false },
      { source: "/admin/hosts/:path*", destination: `/admin/${first}/hosts/:path*`, permanent: false },
      { source: "/admin/accounts", destination: `/admin/${first}/accounts`, permanent: false },
      { source: "/admin/support", destination: `/admin/${first}/support`, permanent: false },
      { source: "/admin/guests/:id/access-card", destination: `/admin/${first}/guests/:id/access-card`, permanent: false },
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
