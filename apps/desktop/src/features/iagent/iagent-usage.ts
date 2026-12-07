import type { IagentUsageSnapshot, IagentUsageSnapshotQuery } from "@pi-desktop/shared";

export type IagentUsageRange = "24h" | "7d" | "30d";

const hourMs = 3_600_000;
const days = { "7d": 7, "30d": 30 };

function calendarDay(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function iagentUsageWindow(range: IagentUsageRange, now = new Date()) {
  const start = new Date(now);
  if (range === "24h") start.setTime(now.getTime() - 24 * hourMs);
  else start.setDate(start.getDate() - (days[range] - 1));
  const query: IagentUsageSnapshotQuery = {
    granularity: range === "24h" ? "hour" : "day",
    startDate: calendarDay(start),
    endDate: calendarDay(now),
  };
  return { query, start, end: now };
}

export function iagentUsagePoints(snapshot: IagentUsageSnapshot, start: Date, end: Date) {
  const hourly = snapshot.granularity === "hour";
  return snapshot.trend.flatMap((point) => {
    const date = new Date(hourly ? point.date.replace(" ", "T") : `${point.date.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(date.valueOf()) || (hourly && (date <= start || date > end))) return [];
    return [{ ...point, time: date }];
  }).sort((left, right) => left.time.getTime() - right.time.getTime());
}
