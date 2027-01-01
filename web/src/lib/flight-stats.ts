import { airlineColorKey } from './flight-colors';

export interface FlightStatEntry {
  date: string;
  origin: string;
  destination: string;
  airline: string;
}

export interface FlightCount {
  label: string;
  count: number;
}

function counts(values: string[]): FlightCount[] {
  const groups = new Map<string, FlightCount>();
  for (const value of values) {
    const label = value.trim().replace(/\s+/g, ' ');
    const normalized = airlineColorKey(label);
    const group = groups.get(normalized);
    if (group) group.count++;
    else groups.set(normalized, { label, count: 1 });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Counts recorded flight segments, not trips, visited countries or verified flown distances. */
export function flightStats(flights: FlightStatEntry[]) {
  const airlines = counts(flights.map((flight) => flight.airline.trim() || 'Unknown airline'));
  const airports = counts(flights.flatMap((flight) => [flight.origin, flight.destination]));
  const years = counts(flights.map((flight) => flight.date.slice(0, 4)))
    .sort((a, b) => a.label.localeCompare(b.label));
  const routes = new Map<string, FlightCount>();
  for (const flight of flights) {
    const route = JSON.stringify([airlineColorKey(flight.origin), airlineColorKey(flight.destination)]);
    const existing = routes.get(route);
    if (existing) existing.count++;
    else routes.set(route, { label: `${flight.origin} → ${flight.destination}`, count: 1 });
  }
  const frequentRoutes = [...routes.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { total: flights.length, airlines, airports, years, routes: frequentRoutes };
}
