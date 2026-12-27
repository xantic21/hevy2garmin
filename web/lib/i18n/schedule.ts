/**
 * The German words for a server's sync schedule (H2G_SERVER_SYNC_SCHEDULE, free
 * text such as "every 2 hours"). The usual forms are translated; anything else
 * stays as the operator wrote it, in quotation marks. Display only.
 */
const UNITS: Record<string, [one: string, many: string]> = {
  minute: ["jede Minute", "Minuten"],
  hour: ["jede Stunde", "Stunden"],
  day: ["jeden Tag", "Tage"],
};

export function germanSchedule(schedule: string): string {
  const m = /^every (?:(\d+) )?(minute|hour|day)s?$/i.exec(schedule.trim());
  if (m) {
    const [one, many] = UNITS[m[2].toLowerCase()];
    return !m[1] || m[1] === "1" ? one : `alle ${m[1]}\u00a0${many}`;
  }
  if (/^hourly$/i.test(schedule.trim())) return "jede Stunde";
  if (/^daily$/i.test(schedule.trim())) return "jeden Tag";
  return `nach dem Zeitplan „${schedule}“`;
}
