import { Container } from "@/components/layout/container";

/** Page wrapper for the manage pages: slim top bar and a wide content area. */
export function ManageShell({
  eventName,
  actions,
  children,
}: {
  eventName: string;
  /** Right side of the top bar, e.g. the signed-in manager's menu. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-card">
        <Container size="wide" className="flex h-14 items-center justify-between gap-4">
          <span className="font-display text-xl font-semibold text-primary">
            {eventName}
            <span className="ml-2 font-sans text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Manage
            </span>
          </span>
          {actions}
        </Container>
      </header>
      <main className="flex-1 py-8">
        <Container size="wide">{children}</Container>
      </main>
    </div>
  );
}
