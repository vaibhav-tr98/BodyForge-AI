const ISO_DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Returns YYYY-MM-DD in the user's local calendar rather than UTC,
 * preventing evening/morning date shifts around midnight UTC.
 */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Shifts a YYYY-MM-DD date string by `offsetDays` in calendar UTC space
 * to avoid local DST/offset skipping bugs.
 */
export function shiftDateString(dateStr: string, offsetDays: number): string {
  const match = ISO_DATE_ONLY_PATTERN.exec(dateStr.trim());
  const baseUtc = match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : (() => {
        const today = getLocalDateString();
        const [y, m, d] = today.split("-").map(Number);
        return Date.UTC(y, m - 1, d);
      })();

  const shifted = new Date(baseUtc + offsetDays * 86_400_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateOnlyParts(dateStr: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE_ONLY_PATTERN.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * Safely formats a date string (`YYYY-MM-DD` or ISO timestamp) for charts/tables.
 */
export function formatShortDateLabel(dateStr: string | null | undefined): string {
  if (!dateStr || typeof dateStr !== "string") return "—";
  const trimmed = dateStr.trim();
  if (ISO_DATE_ONLY_PATTERN.test(trimmed)) {
    const parts = parseDateOnlyParts(trimmed);
    if (!parts) return "—";
    const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Safely formats a date string into Today / Yesterday / localized date.
 */
export function formatFriendlyDateLabel(dateStr: string | null | undefined): string {
  if (!dateStr || typeof dateStr !== "string") return "—";
  const trimmed = dateStr.trim();
  const now = new Date();
  const todayStr = getLocalDateString(now);
  const yesterdayStr = shiftDateString(todayStr, -1);

  if (ISO_DATE_ONLY_PATTERN.test(trimmed)) {
    const parts = parseDateOnlyParts(trimmed);
    if (!parts) return "—";
    const normalized = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
    if (normalized === todayStr) return "Today";
    if (normalized === yesterdayStr) return "Yesterday";
    const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      year: parts.year !== now.getFullYear() ? "numeric" : undefined,
      timeZone: "UTC",
    }).format(d);
  }

  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return "—";
  const dLocalStr = getLocalDateString(d);
  if (dLocalStr === todayStr) return "Today";
  if (dLocalStr === yesterdayStr) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  }).format(d);
}
