import pg from 'pg';
import {digest} from './oidc.mjs';

// Verified issuer/subject → player. Never matches by email; a new identity creates a new player.
export async function resolvePrincipal(c, identity) {
  // Lock the same identity across concurrent first requests, without locking others.
  await c.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [identity.issuer + ':' + identity.subject]);
  const found = await c.query('select p.id,p.scope_key from carve_shared_v1.identities i join carve_shared_v1.players p on p.id=i.player_id where i.issuer=$1 and i.subject=$2 for update of p', [identity.issuer, identity.subject]);
  const rootScope = digest(identity.issuer + ':' + identity.subject);
  if (found.rows.length) {
    const p = found.rows[0];
    if (!p.scope_key) await c.query('update carve_shared_v1.players set scope_key=$2 where id=$1', [p.id, rootScope]);
    return {player_id: p.id, scope: p.scope_key ?? rootScope};
  }
  const row = await c.query('insert into carve_shared_v1.players(scope_key) values($1) returning id', [rootScope]);
  await c.query('insert into carve_shared_v1.identities(issuer,subject,player_id) values($1,$2,$3)', [identity.issuer, identity.subject, row.rows[0].id]);
  return {player_id: row.rows[0].id, scope: rootScope};
}

const ownerOf = async (c, proof) => (await c.query('select player_id from carve_shared_v1.identities where issuer=$1 and subject=$2', [proof.issuer, proof.subject])).rows[0]?.player_id ?? null;

// Revokes every session of a player held in a state blob. Returns whether anything changed.
export function revokePlayer(state, player) {
  let changed = false;
  for (const s of Object.values(state.sessions)) if (s.player_id === player && !s.revoked) { s.revoked = true; changed = true; }
  if (state.current && state.sessions[state.current]?.player_id === player) { state.current = null; changed = true; }
  if (state.refresh && state.sessions[state.refresh.session]?.player_id === player) { state.refresh = null; changed = true; }
  return changed;
}

// Deletes a player and everything linked to it: identities, web sessions and sync rows (by cascade), and
// every native session of that player except those in the excluded instance, whose caller holds its state.
export async function deletePlayer(c, player, exclude = {client: null, binding: null}) {
  const others = await c.query(`select client_id,binding_hash,data from carve_shared_v1.native_instances i
    where not (client_id is not distinct from $2 and binding_hash is not distinct from $3)
      and exists (select 1 from jsonb_each(i.data->'sessions') s where s.value->>'player_id'=$1)
    order by client_id,binding_hash for update`, [player, exclude.client, exclude.binding]);
  for (const o of others.rows) if (revokePlayer(o.data, player))
    await c.query('update carve_shared_v1.native_instances set data=$3 where client_id=$1 and binding_hash=$2', [o.client_id, o.binding_hash, JSON.stringify(o.data)]);
  await c.query('delete from carve_shared_v1.identities where player_id=$1', [player]);
  await c.query('delete from carve_shared_v1.players where id=$1', [player]); // cascades to sync rows and web sessions
}

// Private persistent state; the per-instance row lock serializes grant, refresh, cancel, link and delete.
// Only token, binding and code hashes are persisted, never their wire secrets.
export function createNativeDatabase(connectionString) {
  const pool = new pg.Pool({connectionString, max: 4, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, statement_timeout: 5000});
  return {
    close: () => pool.end(),
    async locate(id) { return (await pool.query('select client_id,binding_hash from carve_shared_v1.native_flow_index where id=$1', [id])).rows[0] ?? null; },
    // Sync sign-in: the current, unrevoked, unexpired session of this install, for a player that still exists.
    async player(client, binding, tokenHash, now) {
      const row = (await pool.query(`select i.data->'sessions'->$3 as session, i.data->>'current' as current from carve_shared_v1.native_instances i
        where i.client_id=$1 and i.binding_hash=$2`, [client, binding, tokenHash])).rows[0];
      const s = row?.session;
      if (!s || s.revoked || !(s.until > now) || row.current !== tokenHash) return null;
      return (await pool.query('select 1 from carve_shared_v1.players where id=$1', [s.player_id])).rowCount ? s.player_id : null;
    },
    async atomic(client, binding, fn, {create = false} = {}) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        if (create) await c.query('insert into carve_shared_v1.native_instances(client_id,binding_hash,data) values($1,$2,$3) on conflict do nothing',
          [client, binding, JSON.stringify({generation: 0, active: null, current: null, refresh: null, flows: {}, sessions: {}, offers: {}})]);
        const row = (await c.query('select data from carve_shared_v1.native_instances where client_id=$1 and binding_hash=$2 for update', [client, binding])).rows[0];
        if (!row) throw Object.assign(Error('handoff_rejected'), {status: 401});
        const state = row.data;
        const result = await fn(state, {
          index: id => c.query('insert into carve_shared_v1.native_flow_index(id,client_id,binding_hash) values($1,$2,$3)', [id, client, binding]),
          principal: proof => resolvePrincipal(c, proof),
          owner: proof => ownerOf(c, proof),
          providers: async player => (await c.query('select issuer from carve_shared_v1.identities where player_id=$1', [player])).rows.map(r => r.issuer),
          async link(actor, proof) {
            for (const key of [actor.issuer + ':' + actor.subject, proof.issuer + ':' + proof.subject].sort()) await c.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [key]);
            const target = await resolvePrincipal(c, actor);
            const existing = await ownerOf(c, proof);
            if (existing && existing !== target.player_id) throw Object.assign(Error('identity_already_owned'), {status: 409});
            if (!existing) await c.query('insert into carve_shared_v1.identities(issuer,subject,player_id) values($1,$2,$3)', [proof.issuer, proof.subject, target.player_id]);
            return target;
          },
          // Deletes the player everywhere. This instance's own sessions are revoked by the caller in `state`.
          deletePlayer: player => deletePlayer(c, player, {client, binding}),
        });
        await c.query('update carve_shared_v1.native_instances set data=$3 where client_id=$1 and binding_hash=$2', [client, binding, JSON.stringify(state)]);
        await c.query('COMMIT'); return result;
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    },
  };
}
