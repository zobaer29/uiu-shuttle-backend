const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const LOCK_ID = '7192846130201';

// Inspect top-level statements without mistaking PL/pgSQL bodies for transactions.
function hasTransactionControl(source) {
  let visible='',i=0;
  while(i<source.length){
    if(source.startsWith('--',i)){const end=source.indexOf('\n',i);i=end<0?source.length:end;visible+=' ';continue;}
    if(source.startsWith('/*',i)){
      let depth=1;i+=2;
      while(i<source.length&&depth){if(source.startsWith('/*',i)){depth++;i+=2;}else if(source.startsWith('*/',i)){depth--;i+=2;}else i++;}
      visible+=' ';continue;
    }
    const char=source[i];
    if(char==="'"||char==='"'){
      i++;
      while(i<source.length){if(source[i]===char){if(source[i+1]===char){i+=2;continue;}i++;break;}if(source[i]==='\\'){i+=2;}else i++;}
      visible+=' literal ';continue;
    }
    const tag=source.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/)?.[0];
    if(tag){const end=source.indexOf(tag,i+tag.length);i=end<0?source.length:end+tag.length;visible+=' body ';continue;}
    visible+=source[i++];
  }
  return /(?:^|;)\s*(BEGIN|COMMIT|ROLLBACK|END|ABORT|START\s+TRANSACTION|PREPARE\s+TRANSACTION)\b/i.test(visible);
}

async function migrate({ connectionString, directory = path.join(__dirname, '../migrations'), target, nodeEnv = process.env.NODE_ENV } = {}) {
  if (!['local', 'test'].includes(target) || nodeEnv === 'production') {
    throw new Error('Migrations require explicit MIGRATION_TARGET=local or test and a non-production execution environment');
  }
  if (!connectionString) throw new Error('MIGRATION_DATABASE_URL is required; application DATABASE_URL is never used');
  const files = (await fs.readdir(directory)).filter(name => /^\d{3,}[-_].*\.sql$/.test(name)).sort();
  const ids = files.map(name => name.match(/^\d+/)[0]);
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate migration version');
  const migrations = await Promise.all(files.map(async name => {
    const source = await fs.readFile(path.join(directory, name), 'utf8');
    // Legacy migration 001 owns its transaction. Wrap its body in our ledger transaction.
    // All future migrations must leave transaction control to the runner.
    const sql = name === '001-active-trip-uniqueness.sql'
      ? source.replace(/^BEGIN;\s*$/gm, '').replace(/^COMMIT;\s*$/gm, '')
      : source;
    if (hasTransactionControl(sql)) {
      throw new Error(`Unsupported transaction control in ${name}`);
    }
    return {name, sql, checksum:createHash('sha256').update(source).digest('hex')};
  }));
  const client = new Client({connectionString, application_name:'shuttle-migration-runner', connectionTimeoutMillis:10000});
  await client.connect();
  let locked = false;
  try {
    const role = (await client.query('SELECT current_user AS name')).rows[0].name;
    if (role !== 'shuttle_migrator') throw new Error('Migrations must connect as the dedicated shuttle_migrator role');
    // Bound lock waits instead of waiting forever for another release process.
    await client.query("SET statement_timeout = '60s'");
    await client.query('SELECT pg_advisory_lock($1::bigint)', [LOCK_ID]);
    locked = true;
    const metadata = await client.query("SELECT 1 FROM pg_namespace WHERE nspname = 'shuttle_meta' AND nspowner = current_user::regrole");
    if (!metadata.rows.length) throw new Error('Provision shuttle_meta owned by shuttle_migrator before migration');
    await client.query(`CREATE TABLE IF NOT EXISTS shuttle_meta.schema_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const recorded = (await client.query('SELECT name, checksum FROM shuttle_meta.schema_migrations')).rows;
    for (const entry of recorded) {
      const current = migrations.find(migration => migration.name === entry.name);
      if (!current || current.checksum !== entry.checksum) throw new Error(`Missing or modified applied migration: ${entry.name}`);
    }
    const applied = [], skipped = [];
    for (const migration of migrations) {
      if (recorded.some(entry => entry.name === migration.name)) { skipped.push(migration.name); continue; }
      if (recorded.some(entry => entry.name > migration.name)) throw new Error(`Out-of-order migration: ${migration.name}`);
      await client.query('BEGIN');
      try {
        await client.query("SET LOCAL lock_timeout = '10s'");
        await client.query(migration.sql);
        await client.query('INSERT INTO shuttle_meta.schema_migrations (name, checksum) VALUES ($1,$2)', [migration.name,migration.checksum]);
        await client.query('COMMIT');
        applied.push(migration.name);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    return {applied, skipped};
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock($1::bigint)', [LOCK_ID]).catch(()=>{});
    await client.end();
  }
}
module.exports = { migrate, hasTransactionControl };
if (require.main === module) {
  migrate({connectionString:process.env.MIGRATION_DATABASE_URL,target:process.env.MIGRATION_TARGET})
    .then(result=>console.log(JSON.stringify(result)))
    .catch(error=>{console.error(`Migration failed: ${error.code || 'configuration/history error'}. No connection credentials are logged.`);process.exitCode=1;});
}
