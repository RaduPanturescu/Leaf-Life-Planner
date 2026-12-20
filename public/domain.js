"use strict";

const euro = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function mortgagePayment(principal, annualRate, years) {
  const months = years * 12, rate = annualRate / 1200;
  if (!(principal > 0) || !(months > 0) || annualRate < 0) return null;
  return rate === 0 ? principal / months : principal * rate / (1 - Math.pow(1 + rate, -months));
}

function occursOn(item, day) {
  if (item.details?.entity_type === "record") return false;
  if (!item.date) return false;
  if (item.kind !== "anniversary") return item.date === day;
  const original = parseDate(item.date), current = parseDate(day);
  if (current.getFullYear() < original.getFullYear()) return false;
  const month = original.getMonth(), date = original.getDate();
  const leapFallback = month === 1 && date === 29 && new Date(current.getFullYear(), 1, 29).getMonth() !== 1;
  return current.getMonth() === month && current.getDate() === (leapFallback ? 28 : date);
}

function documentOccurrences(item) {
  if (item.kind !== "document" || item.details?.entity_type !== "record" || !item.details.expiry_date) return [];
  const expiry = item.details.expiry_date;
  const days = Number(item.details.reminder_days || 0);
  const result = [{ date: expiry, label: `${item.title} expires`, type: "expiry" }];
  if (Number.isInteger(days) && days > 0) {
    const reminder = parseDate(expiry);
    reminder.setDate(reminder.getDate() - days);
    result.push({ date: dateKey(reminder), label: `${item.title} renewal reminder`, type: "reminder" });
  }
  return result;
}

function calendarEntries(items, day) {
  return items.flatMap((item) => {
    const entries = occursOn(item, day) ? [{ item, title: item.title, date: day, derived: false }] : [];
    for (const occurrence of documentOccurrences(item)) {
      if (occurrence.date === day) entries.push({ item, title: occurrence.label, date: day, derived: true });
    }
    return entries;
  });
}

function priorityAppearance(item, day, today = dateKey(new Date())) {
  const priority = ["low", "medium", "high"].includes(item.priority) ? item.priority : "medium";
  const imminentLimit = parseDate(today);
  imminentLimit.setDate(imminentLimit.getDate() + 7);
  return { priority, imminent: priority === "high" && !item.completed && day <= dateKey(imminentLimit) };
}

if (typeof module !== "undefined") {
  module.exports = { dateKey, parseDate, mortgagePayment, occursOn, documentOccurrences, calendarEntries, priorityAppearance };
}
