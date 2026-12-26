import postgres from 'npm:postgres@3.4.7';
import { publishableKey } from '../../../src/services/demo-project.js';
import { createGateway } from './handler.mjs';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, {
  max: 1,
  prepare: false,
  idle_timeout: 10,
  connect_timeout: 8,
  onnotice: () => {},
});

// No API key, patient ID, conversation or report is stored in Postgres.
// This table is intentionally disposable. A restart can invalidate grants.
const store = {
  issue(id: string, secret: string, limit: number, expiresAt: string) {
    return sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(730199410)`;
      const [schema] = await tx`select to_regclass('care_agent.sessions') as existing`;
      if (!schema.existing) {
        await tx`create schema if not exists care_agent`;
        await tx`create unlogged table care_agent.sessions (
          id text primary key, secret text not null,
          cap integer not null check (cap between 1 and 100),
          used integer not null default 0 check (used between 0 and cap),
          expires_at timestamptz not null
        )`;
        await tx`alter table care_agent.sessions enable row level security`;
        await tx`revoke all on table care_agent.sessions from public, anon, authenticated`;
      }
      // Older grants have no agent-specific limits. Migrate only on issuance,
      // under the same lock used for initial creation. Never persist prompts.
      const [counter] = await tx`select 1 from pg_attribute
        where attrelid = 'care_agent.sessions'::regclass
          and attname = 'agent_used' and not attisdropped`;
      if (!counter)
        await tx`alter table care_agent.sessions add column agent_used jsonb not null default '{}'`;
      await tx`delete from care_agent.sessions where expires_at <= now()`;
      const rows = await tx`insert into care_agent.sessions (id, secret, cap, expires_at)
        select ${id}, ${secret}, ${limit}, ${expiresAt}::timestamptz
        where (select count(*) from care_agent.sessions) < 512 returning id`;
      return rows.length > 0;
    });
  },
  async get(id: string) {
    // Accept grants from before the first issuance with the new code.
    const [row] = await sql`select secret, used, to_jsonb(s)->'agent_used' as "agentUsed"
      from care_agent.sessions s
      where id = ${id} and expires_at > now()`;
    return row;
  },
  async claim(id: string, used: number, agentUsed?: Record<string, number>) {
    // Both counts are committed in a single compare-and-increment. A stale
    // per-agent snapshot can never overwrite a newer one at the same usage.
    const counts = agentUsed ? sql`, agent_used = ${sql.json(agentUsed)}` : sql``;
    const [row] = await sql`update care_agent.sessions set used = used + 1 ${counts}
      where id = ${id} and used = ${used} and used < cap and expires_at > now() returning used`;
    return row?.used;
  },
  async remove(id: string) {
    await sql`delete from care_agent.sessions where id = ${id}`;
  },
};

Deno.serve(createGateway(store, publishableKey));
