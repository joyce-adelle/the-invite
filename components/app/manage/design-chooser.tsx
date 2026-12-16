"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Check, FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useEvent } from "@/components/app/event-context";
import { Button, buttonVariants } from "@/components/ui/button";
import { updateEventDesignAction } from "@/lib/actions/event-settings";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

export type DesignOption = { key: string; name: string; description: string };

/** The card designs an event can print on, as pictures to choose from. */
export function DesignChooser({
  designs,
  current,
  canWrite,
}: {
  designs: DesignOption[];
  current: string;
  canWrite: boolean;
}) {
  const { slug } = useEvent();
  const router = useRouter();
  const [saved, setSaved] = useState(current);
  const [chosen, setChosen] = useState(current);
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      try {
        const result = await updateEventDesignAction(slug, chosen);
        if (!result.ok) {
          toast.error(result.message, { duration: 8000 });
          return;
        }
        setSaved(chosen);
        toast.success(result.message);
        // What the card offers (its words and colours) depends on the design.
        router.refresh();
      } catch {
        toast.error("We couldn't reach the server. Check your connection and try again.", { duration: 8000 });
      }
    });
  }

  const disabled = pending || !canWrite;

  return (
    <div className="space-y-4">
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={disabled}>
        <legend className="sr-only">Card design</legend>
        {designs.map((design) => {
          const selected = chosen === design.key;
          return (
            <div
              key={design.key}
              className={cn(
                "overflow-hidden rounded-xl border bg-card/90 shadow-xs transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/60",
                selected && "border-primary ring-2 ring-primary/30",
              )}
            >
              <label className={cn("block", !disabled && "cursor-pointer")}>
                <input
                  type="radio"
                  name="design"
                  value={design.key}
                  checked={selected}
                  onChange={() => setChosen(design.key)}
                  className="peer sr-only"
                />
                <Image
                  src={`/designs/${design.key}.jpg`}
                  alt={`The ${design.name} card, with sample details`}
                  width={720}
                  height={453}
                  className="h-auto w-full"
                />
                <span className="flex items-center justify-between gap-2 px-3 pt-3 font-medium peer-focus-visible:underline">
                  {design.name}
                  {selected && (
                    <span className="inline-flex items-center gap-1 text-sm font-normal text-primary">
                      <Check className="size-4" aria-hidden /> {design.key === saved ? "In use" : "Selected"}
                    </span>
                  )}
                </span>
                <span className="block px-3 pb-2 text-sm text-muted-foreground">{design.description}</span>
              </label>
              <div className="px-3 pb-3">
                <a
                  href={routes.manageSampleCard(slug, design.key)}
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")}
                >
                  <FileDown aria-hidden /> Sample with your details
                </a>
              </div>
            </div>
          );
        })}
      </fieldset>
      <div className="flex items-center gap-3">
        <Button type="button" onClick={save} disabled={disabled || chosen === saved}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save design
        </Button>
        {!canWrite && <p className="text-sm text-muted-foreground">This event can&apos;t be changed right now.</p>}
      </div>
    </div>
  );
}
