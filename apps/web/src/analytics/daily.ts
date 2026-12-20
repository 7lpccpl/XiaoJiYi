function localParts(value: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return Object.fromEntries(formatter.formatToParts(value).map((part) => [part.type, part.value]));
}

export function localDateKey(value: Date, timezone: string): string {
  try {
    const parts = localParts(value, timezone);
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch {
    return value.toISOString().slice(0, 10);
  }
}

export function isDailyAnalysisDue(lastGeneratedAt: string | undefined, timezone: string, now = new Date()): boolean {
  try {
    const parts = localParts(now, timezone);
    if (Number(parts.hour) < 20) return false;
    return !lastGeneratedAt || localDateKey(new Date(lastGeneratedAt), timezone) !== localDateKey(now, timezone);
  } catch {
    return now.getHours() >= 20 && (!lastGeneratedAt || new Date(lastGeneratedAt).toDateString() !== now.toDateString());
  }
}
