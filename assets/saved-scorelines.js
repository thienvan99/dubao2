'use strict';

(() => {
  const source = new URL('../data/forecast2-saved.json', document.currentScript.src);
  let snapshot;

  async function read() {
    if (!snapshot) {
      snapshot = fetch(source, {cache:'no-cache', signal:AbortSignal.timeout(8000)})
        .then(response => {
          if (!response.ok) throw Error('Unable to read saved scorelines');
          return response.json();
        })
        .then(data => {
          if (!Array.isArray(data.rows)) throw Error('Invalid saved scorelines');
          return data;
        })
        .catch(() => {
          snapshot = null;
          return {rows:[]};
        });
    }
    return snapshot;
  }

  const normalized = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
  const timestamp = value => Date.parse(value);
  const kickoff = fixture => timestamp(fixture.calendar_kickoff_utc || fixture.kickoff_utc ||
    (fixture.calendar_date_ict && fixture.calendar_time_ict
      ? fixture.calendar_date_ict+'T'+fixture.calendar_time_ict+'+07:00'
      : null));
  const key = (league,home,away,time) => Number.isFinite(time)
    ? JSON.stringify([normalized(league),normalized(home),normalized(away),time])
    : null;

  function uniquely(index, identity, record) {
    if (identity) index.set(identity,index.has(identity) ? null : record);
  }

  async function home(state) {
    const stored = await read();
    const league = fixture => state.forecast2_league_aliases[fixture.league] ?? fixture.league;
    const identity = fixture => key(league(fixture),fixture.home,fixture.away,kickoff(fixture));
    const now = Date.now();
    const indexed = new Map();
    const byId = new Map();
    const fixtures = [...state.fixtures];
    const forecasts = {...state.forecast2};
    for (const fixture of fixtures) {
      uniquely(byId,fixture.candidate_key,fixture);
      if (!['INACTIVE','CONFLICT'].includes(fixture.calendar_kind)) {
        uniquely(indexed,identity(fixture),fixture);
      }
    }
    for (const {fixture,forecast} of stored.rows) {
      const savedAt = timestamp(forecast.computed_utc);
      const cutoff = timestamp(forecast.kickoff_utc);
      if (!(savedAt<=now && now<cutoff) || kickoff(fixture)!==cutoff) continue;
      const fixtureIdentity = identity(fixture);
      const sameId = byId.get(fixture.candidate_key);
      const sameMatch = indexed.get(fixtureIdentity);
      const target = sameId || sameMatch;
      if (target) {
        if (identity(target)!==fixtureIdentity || ['INACTIVE','CONFLICT'].includes(target.calendar_kind)) continue;
        forecasts[target.candidate_key] ??= forecast;
      } else if (!byId.has(fixture.candidate_key) && !indexed.has(fixtureIdentity)) {
        fixtures.push(fixture);
        byId.set(fixture.candidate_key,fixture);
        indexed.set(fixtureIdentity,fixture);
        forecasts[fixture.candidate_key] = forecast;
      }
    }
    return {...state,fixtures,forecast2:forecasts,
      forecast2_revision:[state.published_utc,stored.saved_snapshot_utc ?? null]};
  }

  async function review(rows) {
    if (!rows.length) return rows;
    const stored = await read();
    const indexed = new Map();
    for (const {fixture,forecast,review_leagues} of stored.rows) {
      for (const league of new Set(review_leagues.map(normalized))) {
        uniquely(indexed,key(league,fixture.home,fixture.away,kickoff(fixture)),forecast);
      }
    }
    return rows.map(row => {
      if (row.forecast2?.top3?.length || row.prediction2_top3?.length) return row;
      const time = timestamp(row.kickoff_utc);
      const forecast = indexed.get(key(row.league,row.home,row.away,time));
      return forecast && timestamp(forecast.computed_utc)<time ? {...row,forecast2:forecast} : row;
    });
  }

  window.bacazoSavedScorelines = {home,review};
})();
