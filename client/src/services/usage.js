export function dayKey(date = new Date()) {
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function quietNow(settings, clock) {
  const { quiet, quietStart: start, quietEnd: end } = settings;
  return quiet && (start < end ? clock >= start && clock < end : clock >= start || clock < end);
}

export function weekTotals(rows, today = new Date()) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today);
    date.setDate(date.getDate() - 6 + i);
    const day = dayKey(date);
    const items = rows.filter((row) => row.day === day);
    return { day, label: date.toLocaleDateString(undefined, { weekday: "short" }),
      items, seconds: items.reduce((sum, row) => sum + row.seconds, 0) };
  });
}
