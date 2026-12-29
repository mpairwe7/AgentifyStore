import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { neon } from '@neondatabase/serverless';
import { loadEnvLocal } from './env-local.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const SCHEMA_PATH = resolve(ROOT, 'db/schema.sql');

function splitSqlStatements(source) {
  const statements = [];
  let current = '';
  let hasCode = false;
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '-' && next === '-') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    if (ch === "'") {
      hasCode = true;
      current += ch;
      i += 1;
      while (i < source.length) {
        const inner = source[i];
        current += inner;
        i += 1;
        if (inner === "'") {
          if (source[i] === "'") {
            current += source[i];
            i += 1;
          } else {
            break;
          }
        }
      }
      continue;
    }

    if (ch === '$') {
      const rest = source.slice(i);
      const tagMatch = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(rest);
      if (tagMatch) {
        const tag = tagMatch[0];
        const endIdx = source.indexOf(tag, i + tag.length);
        if (endIdx !== -1) {
          hasCode = true;
          current += source.slice(i, endIdx + tag.length);
          i = endIdx + tag.length;
          continue;
        }
      }
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (hasCode && trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      hasCode = false;
      i += 1;
      continue;
    }

    if (!/\s/.test(ch)) hasCode = true;
    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (hasCode && tail.length > 0) {
    statements.push(tail);
  }
  return statements;
}

async function main() {
  loadEnvLocal(ROOT);
  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Missing DATABASE_URL_UNPOOLED or DATABASE_URL in environment or .env.local');
  }

  const schemaSql = readFileSync(SCHEMA_PATH, 'utf-8');
  const statements = splitSqlStatements(schemaSql);

  const sql = neon(connectionString);
  for (const statement of statements) {
    await sql.query(statement);
  }

  const verification = await sql`
    SELECT
      to_regclass('public.ap2_orders') AS orders_table,
      to_regclass('public.api_rate_limits') AS rate_limits_table,
      current_database() AS database_name
  `;
  const row = verification[0];
  if (!row || row.orders_table !== 'ap2_orders' || row.rate_limits_table !== 'api_rate_limits') {
    throw new Error('Migration verification failed: expected public.ap2_orders and public.api_rate_limits');
  }

  process.stdout.write(
    JSON.stringify({
      ok: true,
      statementsApplied: statements.length,
      database: row.database_name,
      tables: [row.orders_table, row.rate_limits_table],
    }) + '\n',
  );
}

main().catch((error) => {
  process.stderr.write(`db-migrate error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
