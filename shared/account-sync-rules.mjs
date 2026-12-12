// Reference merge rules for shared/account-sync-v1.json. The server applies these;
// web and native replay shared/fixtures/account-sync-v1-vectors.json against their own copies.
// Pure functions over plain JSON: no clocks, no randomness, no I/O.

const MODES = ['challenge', 'practice'];
const ID = /^[\x21-\x7e]{1,160}$/;
const int = (v, max = 1e6) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function blank() {
  return {revision: 0, balance: 0, seen: [], records: [], bests: {challenge: 0, practice: 0}, unlocked: ['pulse'],
    equipped: {skill: 'pulse', at: 0}, lessons: [], profile: {avatar: {value: null, at: 0}, name: {value: null, at: 0}}, daily: null};
}

// Ranking used by both clients: height, then score, then faster time.
const rank = (a, b) => b.height - a.height || b.score - a.score || a.seconds - b.seconds || (a.run_id < b.run_id ? -1 : 1);
// Records hold only primitive values; compare by field, never by key order (Postgres jsonb and GDScript reorder keys).
const sameRecord = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);

function validRecord(r) {
  return r && typeof r.run_id === 'string' && ID.test(r.run_id) && MODES.includes(r.mode) && ['gameover', 'banked', 'active', 'restarted'].includes(r.outcome) &&
    int(r.height) && int(r.score, 1e12) && int(r.seconds, 1e8) && Number.isInteger(r.lives) && r.lives >= 0 && r.lives <= 3 && (r.daily === undefined || date(r.daily));
}

// Applies one push in order. Returns the new state, the event ids or indexes it rejected, and whether anything changed.
export function push(state, events) {
  const s = structuredClone(state), seen = new Set(s.seen), rejected = [];
  let changed = false;
  const reject = (e, reason) => rejected.push({event: e?.event_id ?? e?.run_id ?? e?.grant_id ?? e?.kind ?? null, reason});

  const record = r => {
    if (!validRecord(r)) return reject(r, 'invalid');
    if (r.outcome === 'active') return reject(r, 'active');
    if (r.height === 0) return reject(r, 'unranked'); // both clients keep only climbs of at least 1 m
    const old = s.records.find(x => x.run_id === r.run_id);
    if (old) return sameRecord(old, r) ? undefined : reject(r, 'conflict');
    s.records.push(structuredClone(r)); changed = true;
    if (r.height > s.bests[r.mode]) s.bests[r.mode] = r.height;
    s.records = MODES.flatMap(m => s.records.filter(x => x.mode === m).sort(rank).slice(0, 10));
  };
  const credit = (id, amount) => {
    if (seen.has(id)) return;
    seen.add(id); s.balance += amount; changed = true;
  };
  const spend = (e) => {
    if (seen.has(e.event_id)) return; // the same action from another device, or a retry
    if (s.balance < e.amount) return reject(e, 'insufficient'); // not marked seen: a later, funded attempt may succeed
    seen.add(e.event_id); s.balance -= e.amount; changed = true;
    if (e.event_id.startsWith('unlock:')) { const skill = e.event_id.slice(7); if (!s.unlocked.includes(skill)) s.unlocked.push(skill); }
  };
  const best = (mode, height) => { if (height > s.bests[mode]) { s.bests[mode] = height; changed = true; } };

  for (const e of events) {
    switch (e?.kind) {
      case 'record': record(e.record); break;
      case 'credit':
        if (typeof e.event_id !== 'string' || !ID.test(e.event_id) || e.event_id.startsWith('unlock:') || e.event_id.startsWith('import:') || !int(e.amount) || e.amount === 0) { reject(e, 'invalid'); break; }
        credit(e.event_id, e.amount); break;
      case 'spend':
        if (typeof e.event_id !== 'string' || !ID.test(e.event_id) || e.event_id.startsWith('import:') || !int(e.amount)) { reject(e, 'invalid'); break; }
        spend(e); break;
      case 'equip':
        if (typeof e.skill !== 'string' || !int(e.at, 1e15)) { reject(e, 'invalid'); break; }
        if (!s.unlocked.includes(e.skill)) { reject(e, 'locked'); break; }
        if (e.at > s.equipped.at) { s.equipped = {skill: e.skill, at: e.at}; changed = true; }
        break;
      case 'lesson':
        if (typeof e.id !== 'string' || !ID.test(e.id)) { reject(e, 'invalid'); break; }
        if (!s.lessons.includes(e.id)) { s.lessons.push(e.id); s.lessons.sort(); changed = true; }
        break;
      case 'best':
        if (!MODES.includes(e.mode) || !int(e.height)) { reject(e, 'invalid'); break; }
        best(e.mode, e.height); break;
      case 'profile':
        if (!int(e.at, 1e15) || (e.avatar === undefined && e.name === undefined)) { reject(e, 'invalid'); break; }
        for (const k of ['avatar', 'name']) if (e[k] !== undefined) {
          if (typeof e[k] !== 'string' || [...e[k]].length > 32) { reject(e, 'invalid'); continue; }
          if (e.at > s.profile[k].at) { s.profile[k] = {value: e[k], at: e.at}; changed = true; }
        }
        break;
      case 'daily': {
        const d = e.result;
        if (!d || !date(d.date) || !Number.isInteger(d.number) || d.number < 1 || !int(d.height) || !int(d.perfects) || !Number.isInteger(d.lives) || d.lives < 0 || d.lives > 3) { reject(e, 'invalid'); break; }
        if (!s.daily || d.date > s.daily.date) { s.daily = structuredClone(d); changed = true; } // first accepted per date wins; older dates are ignored
        break;
      }
      case 'import': {
        const id = 'import:' + e.grant_id;
        if (typeof e.grant_id !== 'string' || !ID.test(id) || !int(e.bounty) || !Array.isArray(e.records) || !Array.isArray(e.unlocked) || typeof e.bests !== 'object' || !e.bests || Array.isArray(e.bests)) { reject(e, 'invalid'); break; }
        if (seen.has(id)) break; // a retried grant adds nothing
        seen.add(id); changed = true; s.balance += e.bounty;
        for (const skill of e.unlocked) if (typeof skill === 'string' && skill !== 'pulse') spend({event_id: 'unlock:' + skill, amount: 0});
        for (const r of e.records) record(r);
        for (const m of MODES) if (e.bests[m] !== undefined && int(e.bests[m])) best(m, e.bests[m]);
        break;
      }
      default: reject(e, 'invalid');
    }
  }
  s.seen = [...seen].sort();
  if (changed) s.revision++;
  return {state: s, rejected};
}

// What a client receives. `seen` stays on the server.
export function snapshot(state) { const {seen, ...rest} = state; return rest; }

export function pull(state, since) { return since === state.revision ? {revision: state.revision, unchanged: true} : {revision: state.revision, snapshot: snapshot(state)}; }

// Refresh-token family: single use, with a 60 s lost-response window; any later reuse revokes the family.
export function refresh(family, token, now) {
  const f = structuredClone(family);
  if (f.revoked) return {family: f, result: 'revoked'};
  if (token === f.current) { f.previous = f.current; f.current = f.prefix + ':' + (++f.counter); f.rotatedAt = now; return {family: f, result: f.current}; }
  if (token === f.previous && now - f.rotatedAt <= 60) return {family: f, result: f.current};
  f.revoked = true; return {family: f, result: 'revoked'};
}
