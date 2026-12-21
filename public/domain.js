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
  if (item.kind === "budget" || item.kind === "loan") return false;
  if (item.details?.entity_type === "record") return false;
  if (!item.date) return false;
  if (item.kind === "medication" && item.details?.recurrence === "daily") {
    return day >= item.date && (!item.details.end_date || day <= item.details.end_date);
  }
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

function cardExpiryOccurrences(item) {
  if (item.kind !== "budget" || item.details?.budget_type !== "card") return [];
  const expiry = item.details.expiry_month;
  if (typeof expiry !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(expiry)) return [];
  const year = Number(expiry.slice(0, 4));
  if (!year) return [];
  const month = Number(expiry.slice(5));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return [{ date: `${expiry}-${days[month - 1]}`, label: `${item.title} expires`, type: "card-expiry" }];
}

function calendarEntries(items, day) {
  return items.flatMap((item) => {
    if (item.kind === "loan") {
      const calculate = typeof loanItemCalculation === "function" ? loanItemCalculation
        : typeof module !== "undefined" ? require("./loans.js").loanItemCalculation : null;
      const calculation = calculate?.(item);
      const payment = calculation?.schedule.find((entry) => entry.dateKey === day);
      return payment ? [{ item, title: `${item.title} · installment ${payment.number}`, date: day,
        derived: true, installment: payment, completed: payment.number <= calculation.paymentsMade,
        next: payment.number === calculation.paymentsMade + 1 }] : [];
    }
    const derived = item.kind === "medication";
    const entries = occursOn(item, day) ? [{ item, title: item.title, date: day, derived }] : [];
    for (const occurrence of [...documentOccurrences(item), ...cardExpiryOccurrences(item)]) {
      if (occurrence.date === day) entries.push({ item, title: occurrence.label, date: day, derived: true });
    }
    return entries;
  });
}

function calendarGroup(kind) {
  if (kind === "event" || kind === "anniversary") return kind;
  if (kind === "todo" || kind === "shopping") return "todo";
  return "admin";
}

function completableCalendarItems(items, start, end = start) {
  return items.filter((item) => !item.completed
    && item.date && item.date >= start && item.date <= end
    && item.kind !== "anniversary"
    && item.kind !== "medication"
    && item.kind !== "loan"
    && item.kind !== "budget"
    && item.details?.entity_type !== "record"
    && !item.details?.budget_type);
}

function upcomingTasks(items, today = new Date()) {
  const start = dateKey(today);
  const end = dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6));
  return items.filter((item) => item.kind === "todo" && !item.completed
    && item.date && item.date >= start && item.date <= end);
}

function priorityAppearance(item, day, today = dateKey(new Date())) {
  const priority = ["low", "medium", "high"].includes(item.priority) ? item.priority : "medium";
  const imminentLimit = parseDate(today);
  imminentLimit.setDate(imminentLimit.getDate() + 7);
  return { priority, imminent: priority === "high" && !item.completed && day <= dateKey(imminentLimit) };
}

if (typeof module !== "undefined") {
  module.exports = { dateKey, parseDate, mortgagePayment, occursOn, documentOccurrences, cardExpiryOccurrences, calendarEntries, calendarGroup, completableCalendarItems, upcomingTasks, priorityAppearance };
}
