"use strict";

const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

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
  if (!item.date) return false;
  if (item.kind !== "anniversary") return item.date === day;
  const original = parseDate(item.date), current = parseDate(day);
  if (current.getFullYear() < original.getFullYear()) return false;
  const month = original.getMonth(), date = original.getDate();
  const leapFallback = month === 1 && date === 29 && new Date(current.getFullYear(), 1, 29).getMonth() !== 1;
  return current.getMonth() === month && current.getDate() === (leapFallback ? 28 : date);
}

if (typeof module !== "undefined") {
  module.exports = { dateKey, parseDate, mortgagePayment, occursOn };
}
