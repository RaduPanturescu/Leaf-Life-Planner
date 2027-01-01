import { investmentFx, MarketRetry, nyseMarketOpen } from './market';

const zone = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const dayMs = 86400000;
const maxRateAge = 5 * 60 * 1000;
const stateRetryInterval = 5 * 60 * 1000;
const maxStateAge = 30 * 1000;

function eastern(ms: number) {
  const parts = Object.fromEntries(zone.formatToParts(ms).map(({ type, value }) => [type, value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    date: `${parts.year}-${parts.month}-${parts.day}`,
    seconds: Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second)
  };
}

const utcDay = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day);
const weekday = (day: number) => new Date(day).getUTCDay();
const nthWeekday = (year: number, month: number, weekdayNumber: number, n: number) => {
  const first = utcDay(year, month, 1);
  return first + ((weekdayNumber - weekday(first) + 7) % 7 + (n - 1) * 7) * dayMs;
};
const observed = (day: number) =>
  day + (weekday(day) === 6 ? -dayMs : weekday(day) === 0 ? dayMs : 0);

function easter(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return utcDay(year, month, (h + l - 7 * m + 114) % 31 + 1);
}

// Planned NYSE regular sessions only; exceptional exchange closures require exchange-state data.
function session(ms: number): { date: string; open: boolean; supported: boolean } {
  const local = eastern(ms);
  const { year, month, day, date, seconds } = local;
  if (year < 2022 || year > 2099) return { date, open: false, supported: false };
  const current = utcDay(year, month, day);
  const newYear = utcDay(year, 1, 1);
  // NYSE does not observe a Saturday New Year's Day on the preceding Friday.
  const newYearObserved = weekday(newYear) === 0 ? newYear + dayMs : newYear;
  const memorial = utcDay(year, 5, 31) - ((weekday(utcDay(year, 5, 31)) + 6) % 7) * dayMs;
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  const holidays = [
    newYearObserved, nthWeekday(year, 1, 1, 3), nthWeekday(year, 2, 1, 3),
    easter(year) - 2 * dayMs, memorial, observed(utcDay(year, 6, 19)),
    observed(utcDay(year, 7, 4)), nthWeekday(year, 9, 1, 1),
    thanksgiving, observed(utcDay(year, 12, 25))
  ];
  const businessDay = weekday(current) !== 0 && weekday(current) !== 6 && !holidays.includes(current);
  const early = current === thanksgiving + dayMs ||
    (month === 7 && day === 3) || (month === 12 && day === 24);
  return { date, supported: true,
    open: businessDay && seconds >= 9 * 3600 + 30 * 60 && seconds < (early ? 13 : 16) * 3600 };
}

export type ScheduledFxResult =
  | { status: 'recorded' | 'already_recorded'; marketDate: string }
  | { status: 'outside_session' | 'market_closed' | 'unsupported_calendar' | 'not_configured' | 'retry'; marketDate: string };

/**
 * Call periodically with the trigger's scheduled epoch milliseconds. Both the trigger and
 * actual execution must fall within the same planned NYSE session. The provider must also
 * report XNYS open. State attempts are shared and spaced by five minutes, including failures.
 */
export async function runScheduledFx(db: D1Database, apiKey: string | undefined,
  scheduledTime: number): Promise<ScheduledFxResult> {
  if (!Number.isFinite(scheduledTime) || !Number.isFinite(new Date(scheduledTime).getTime()))
    throw new RangeError('Invalid scheduled time');
  const scheduled = session(scheduledTime);
  const actual = session(Date.now());
  if (!scheduled.supported || !actual.supported)
    return { status: 'unsupported_calendar', marketDate: scheduled.date };
  if (!scheduled.open || !actual.open || scheduled.date !== actual.date || scheduledTime > Date.now())
    return { status: 'outside_session', marketDate: scheduled.date };
  const marketDate = scheduled.date;
  const existing = await db.prepare('SELECT market_date FROM fx_history WHERE market_date=?')
    .bind(marketDate).first();
  if (existing) return { status: 'already_recorded', marketDate };
  if (!apiKey) return { status: 'not_configured', marketDate };

  const stateStarted = Date.now();
  const claim = await db.prepare(
    `INSERT INTO fx_schedule_state(key,next_attempt) VALUES('XNYS',?)
     ON CONFLICT(key) DO UPDATE SET next_attempt=excluded.next_attempt
     WHERE fx_schedule_state.next_attempt<=?`
  ).bind(stateStarted + stateRetryInterval, stateStarted).run();
  if (!claim.meta.changes) return { status: 'retry', marketDate };

  let fx: Awaited<ReturnType<typeof investmentFx>>;
  try {
    if (!await nyseMarketOpen(db, apiKey)) return { status: 'market_closed', marketDate };
    const afterState = session(Date.now());
    if (!afterState.open || afterState.date !== marketDate || Date.now() - stateStarted > maxStateAge)
      return { status: 'retry', marketDate };
    fx = await investmentFx(db, apiKey);
  } catch (e) {
    if (e instanceof MarketRetry || (typeof e === 'object' && e !== null &&
        'status' in e && (e.status === 502 || e.status === 503)))
      return { status: 'retry', marketDate };
    throw e;
  }
  const now = Date.now(), after = session(now);
  const asOf = Date.parse(fx.asOf), fetched = Date.parse(fx.fetchedAt);
  const asOfSession = session(asOf), fetchedSession = session(fetched);
  if (fx.stale || !after.open || after.date !== marketDate || now < stateStarted ||
      now - stateStarted > maxStateAge ||
      !asOfSession.open || asOfSession.date !== marketDate ||
      !fetchedSession.open || fetchedSession.date !== marketDate ||
      asOf > now || fetched > now || now - asOf > maxRateAge || now - fetched > maxRateAge)
    return { status: 'retry', marketDate };
  const inserted = await db.prepare(
    `INSERT OR IGNORE INTO fx_history
     (market_date,usd_eur,provider_as_of,fetched_at,market_state_checked_at) VALUES(?,?,?,?,?)`
  ).bind(marketDate, fx.usdEur, fx.asOf, fx.fetchedAt, new Date(stateStarted).toISOString()).run();
  return { status: inserted.meta.changes ? 'recorded' : 'already_recorded', marketDate };
}
