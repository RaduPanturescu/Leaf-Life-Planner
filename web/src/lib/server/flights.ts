import { error } from '@sveltejs/kit';
import type { Flight, FlightCommand } from '$lib/flights';

const selectFlights = (db: D1Database, owner: string) => db.prepare(
  `SELECT id,date,origin,destination,airline,flight_number AS flightNumber,notes,updated_at AS updatedAt
   FROM flights WHERE owner=? ORDER BY date DESC,id`
).bind(owner);

export async function flights(db: D1Database, owner: string): Promise<Flight[]> {
  return (await selectFlights(db, owner).all<Flight>()).results;
}

export async function changeFlights(db: D1Database, owner: string, command: FlightCommand): Promise<Flight[]> {
  let write: D1PreparedStatement;
  if (command.action === 'delete') {
    write = db.prepare('DELETE FROM flights WHERE owner=? AND id=? AND updated_at=?')
      .bind(owner, command.id, command.updatedAt);
  } else {
    const flight = command.flight;
    if (flight.id && flight.updatedAt) {
      const stamp = new Date(Math.max(Date.now(), Date.parse(flight.updatedAt) + 1)).toISOString();
      write = db.prepare(
        `UPDATE flights SET date=?,origin=?,destination=?,airline=?,flight_number=?,notes=?,updated_at=?
         WHERE owner=? AND id=? AND updated_at=?`
      ).bind(flight.date, flight.origin, flight.destination, flight.airline, flight.flightNumber, flight.notes,
        stamp, owner, flight.id, flight.updatedAt);
    } else {
      write = db.prepare(
        `INSERT INTO flights(id,owner,date,origin,destination,airline,flight_number,notes,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?)`
      ).bind(crypto.randomUUID(), owner, flight.date, flight.origin, flight.destination, flight.airline,
        flight.flightNumber, flight.notes, new Date().toISOString());
    }
  }
  const [result, list] = await db.batch<Flight>([write, selectFlights(db, owner)]);
  if (!result.meta.changes) error(409, 'Flight changed or no longer exists. Reload and try again.');
  return list.results;
}
