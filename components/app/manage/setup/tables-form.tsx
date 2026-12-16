"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { useHostAction } from "@/components/app/manage/hosts/use-host-action";
import Field from "@/components/common/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateEventSettingsAction } from "@/lib/actions/hosts";

/** How many tables and seats: the same setting as on the Hosts page. */
export function TablesForm({ maxTables, seatsPerTable, canWrite }: { maxTables: number; seatsPerTable: number; canWrite: boolean }) {
  const { pending, run, slug } = useHostAction();
  const [values, setValues] = useState({ maxTables: String(maxTables), seatsPerTable: String(seatsPerTable) });
  const [saved, setSaved] = useState(values);
  const guests = Number(values.maxTables) * Number(values.seatsPerTable);
  const disabled = pending || !canWrite;

  return (
    <form
      noValidate
      className="space-y-5"
      aria-label="Tables"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => updateEventSettingsAction(slug, { maxTables: Number(values.maxTables), seatsPerTable: Number(values.seatsPerTable) }),
          () => setSaved(values),
        );
      }}
    >
      <div className="grid max-w-md grid-cols-2 gap-4">
        <Field
          id="setup-max-tables"
          label="Number of tables"
          input={
            <Input
              id="setup-max-tables"
              type="number"
              inputMode="numeric"
              min={1}
              max={500}
              value={values.maxTables}
              onChange={(e) => setValues((v) => ({ ...v, maxTables: e.target.value }))}
              disabled={disabled}
            />
          }
        />
        <Field
          id="setup-seats"
          label="Seats per table"
          input={
            <Input
              id="setup-seats"
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              value={values.seatsPerTable}
              onChange={(e) => setValues((v) => ({ ...v, seatsPerTable: e.target.value }))}
              disabled={disabled}
            />
          }
        />
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {Number.isFinite(guests) && guests > 0 ? `Room for ${guests.toLocaleString("en")} guests.` : "Enter whole numbers."} You give
        tables to hosts on the Hosts page.
      </p>
      <Button type="submit" disabled={disabled || (values.maxTables === saved.maxTables && values.seatsPerTable === saved.seatsPerTable)}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Save tables
      </Button>
    </form>
  );
}
