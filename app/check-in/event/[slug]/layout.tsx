import { Suspense } from "react";

import { CheckInFrame } from "@/components/app/check-in/check-in-frame";

// Each page under here still checks access itself (requireEventRole): layouts
// aren't re-rendered on client-side navigation.
export default function CheckInEventLayout({ params, children }: LayoutProps<"/check-in/event/[slug]">) {
  return (
    <Suspense fallback={null}>
      <CheckInFrame params={params}>{children}</CheckInFrame>
    </Suspense>
  );
}
