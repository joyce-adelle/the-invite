// Dates are shown in the event's own time zone (Event.timeZone), whatever the
// reader's or the server's is. Safe to import from client components.

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string, time: boolean): Intl.DateTimeFormat {
  const key = `${timeZone}|${time}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", ...(time && { timeStyle: "short" }), timeZone });
    formatters.set(key, format);
  }
  return format;
}

/** Date, and with `time` the time too, of an instant, in the event's time zone. */
export function formatDate(value: Date, timeZone: string, time = false): string {
  return formatter(timeZone, time).format(value);
}

/** Date and time of an instant, in the event's time zone. */
export function formatDateTime(value: Date, timeZone: string): string {
  return formatDate(value, timeZone, true);
}
