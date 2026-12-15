import { Suspense } from "react";

import { AdminFrame } from "@/components/app/admin/admin-frame";

export const metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

async function Frame({ params, children }: { params: LayoutProps<"/admin/[slug]">["params"]; children: React.ReactNode }) {
  const { slug } = await params;
  return <AdminFrame slug={slug}>{children}</AdminFrame>;
}

// Each page under here must still check access itself (requireEventRole):
// layouts aren't re-rendered on client-side navigation.
export default function AdminLayout({ params, children }: LayoutProps<"/admin/[slug]">) {
  return (
    <Suspense fallback={null}>
      <Frame params={params}>{children}</Frame>
    </Suspense>
  );
}
