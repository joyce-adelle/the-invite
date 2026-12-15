import { Suspense } from "react";

import { ManageFrame } from "@/components/app/manage/manage-frame";

export const metadata = {
  title: "Manage",
  robots: { index: false, follow: false },
};

async function Frame({ params, children }: { params: LayoutProps<"/manage/[slug]">["params"]; children: React.ReactNode }) {
  const { slug } = await params;
  return <ManageFrame slug={slug}>{children}</ManageFrame>;
}

// Each page under here must still check access itself (requireEventRole):
// layouts aren't re-rendered on client-side navigation.
export default function ManageLayout({ params, children }: LayoutProps<"/manage/[slug]">) {
  return (
    <Suspense fallback={null}>
      <Frame params={params}>{children}</Frame>
    </Suspense>
  );
}
