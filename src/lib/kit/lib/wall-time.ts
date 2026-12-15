// Resolve a calendar time in an IANA zone without using the device's zone.
// During offset changes the same wall time can occur twice, or not at all.
export function resolveWallTime(input: string, zone: string): Date[] | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/u.exec(input);
  if (!m) return null;
  const wall = m[1] + "T" + m[2] + ":" + (m[3] ?? "00") + ".000Z";
  const guess = Date.parse(wall);
  if (!Number.isFinite(guess) || new Date(guess).toISOString() !== wall) return null;

  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const local = (instant: number) => {
    const p = Object.fromEntries(clock.formatToParts(instant).map(({ type, value }) => [type, value]));
    return Date.parse(p.year.padStart(4, "0") + "-" + p.month + "-" + p.day + "T" + p.hour + ":" + p.minute + ":" + p.second + ".000Z");
  };
  const matches = new Set<number>();
  // Sample on both sides so both offsets are considered, including non-hour and date-line changes.
  for (let h = -36; h <= 36; h += 6) {
    const sample = guess + h * 3600000;
    const instant = guess - (local(sample) - sample);
    if (Number.isFinite(instant) && local(instant) === guess) matches.add(instant);
  }
  return [...matches].sort((a, b) => a - b).map((ms) => new Date(ms));
}
