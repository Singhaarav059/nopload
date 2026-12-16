// ISO calendar dates have no time zone; UTC is only used as an arithmetic grid.
export function calendarDate(input: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(input)) return null;
  const date = new Date(input + "T00:00:00Z");
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== input || date.getUTCFullYear() < 1) return null;
  return date;
}

export function addCalendar(input: string, amount: number, unit: string): Date | null {
  const date = calendarDate(input);
  if (!date || !Number.isSafeInteger(amount)) return null;
  if (unit === "m" || unit === "y") {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + amount * (unit === "y" ? 12 : 1));
    const end = new Date(date);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    date.setUTCDate(Math.min(day, end.getUTCDate()));
  } else if (unit === "bd" && amount) {
    const direction = Math.sign(amount);
    // Land on the first counted weekday before jumping whole five-day workweeks.
    do { date.setUTCDate(date.getUTCDate() + direction); } while (date.getUTCDay() % 6 === 0);
    const left = Math.abs(amount) - 1;
    date.setUTCDate(date.getUTCDate() + direction * Math.floor(left / 5) * 7);
    for (let remaining = left % 5; remaining && Number.isFinite(+date);) {
      date.setUTCDate(date.getUTCDate() + direction);
      if (date.getUTCDay() % 6) remaining--;
    }
  } else if (unit !== "bd") {
    date.setUTCDate(date.getUTCDate() + amount * (unit === "w" ? 7 : 1));
  }
  return Number.isFinite(+date) && date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999 ? date : null;
}

export const civilDays = (from: Date, to: Date) => (+to - +from) / 86_400_000;
export const isWorkingDay = (weekday: number, saturday = false) => weekday >= 1 && weekday <= (saturday ? 6 : 5);

// Count inclusive calendar dates. A single cycle accounts for full weeks, and
// only the final six dates plus the holidays need to be inspected.
export function workingDays(from: Date, to: Date, saturday = false, holidays: readonly string[] = []) {
  const [start, end] = to < from ? [to, from] : [from, to];
  const days = civilDays(start, end) + 1;
  let work = Math.floor(days / 7) * (saturday ? 6 : 5), skipped = 0;
  for (let i = 0; i < days % 7; i++) if (isWorkingDay((start.getUTCDay() + i) % 7, saturday)) work++;
  for (const entry of new Set(holidays)) {
    const day = calendarDate(entry);
    if (day && day >= start && day <= end && isWorkingDay(day.getUTCDay(), saturday)) skipped++;
  }
  return { days, work: work - skipped, skipped };
}

const isoDate = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

export function calendarAge(born: Date, on: Date, leap: "feb" | "mar" = "mar") {
  if (on < born) return null;
  const month = born.getUTCMonth() + 1, day = born.getUTCDate();
  const anniversary = (year: number) => calendarDate(isoDate(year, month, day))
    ?? (month === 2 && day === 29 ? calendarDate(isoDate(year, leap === "feb" ? 2 : 3, leap === "feb" ? 28 : 1)) : null);
  const y = on.getUTCFullYear(), thisBirthday = anniversary(y)!;
  const years = y - born.getUTCFullYear() - (on < thisBirthday ? 1 : 0);
  const start = anniversary(born.getUTCFullYear() + years)!;
  let months = Math.min(11, (y - start.getUTCFullYear()) * 12 + on.getUTCMonth() - start.getUTCMonth());
  const monthDate = (m: number) => addCalendar(start.toISOString().slice(0, 10), m, "m")!;
  if (monthDate(months) > on) months--;
  return { years, months, days: civilDays(monthDate(months), on), totalDays: civilDays(born, on), next: thisBirthday >= on ? thisBirthday : anniversary(y + 1) };
}

export function isoWeekOf(date: Date) {
  const thursday = new Date(date);
  const weekday = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - weekday);
  const year = thursday.getUTCFullYear();
  const jan1 = new Date(thursday);
  jan1.setUTCMonth(0, 1);
  return { year, week: Math.floor(civilDays(jan1, thursday) / 7) + 1, weekday };
}
