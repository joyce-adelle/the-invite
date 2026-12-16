import { Container } from "@/components/layout/container";

/** Page wrapper for the manage pages: slim top bar and a wide content area. */
export function ManageShell({
  eventName,
  label = "Manage",
  actions,
  children,
}: {
  eventName: string;
  /** The small word beside the name: which area this is. */
  label?: string;
  /** Right side of the top bar, e.g. the signed-in manager's menu. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-card">
        <Container size="wide" className="flex h-14 items-center justify-between gap-4">
          <span className="min-w-0 truncate font-display text-xl font-semibold text-primary">
            {eventName}
            <span className="ml-2 hidden font-sans text-xs font-medium tracking-wide text-muted-foreground uppercase sm:inline">
              {label}
            </span>
          </span>
          <div className="shrink-0">{actions}</div>
        </Container>
      </header>
      <main className="flex-1 py-8">
        <Container size="wide">{children}</Container>
      </main>
    </div>
  );
}
