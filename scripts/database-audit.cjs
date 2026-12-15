// Read-only inventory. Never falls back to application or production credentials.
const {Client}=require('pg');
async function audit(connectionString){
 if(!connectionString)throw new Error('Explicit AUDIT_DATABASE_URL required');
 const client=new Client({connectionString,application_name:'shuttle-readonly-database-audit',connectionTimeoutMillis:5000});
 await client.connect();
 try{
  await client.query('BEGIN READ ONLY');await client.query("SET LOCAL statement_timeout='5s'");
  const indexes=(await client.query(`SELECT t.relname AS table_name,i.relname AS index_name,pg_get_indexdef(i.oid) AS definition,x.indisvalid,x.indisunique,x.indisprimary,pg_relation_size(i.oid)::text AS bytes
   FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' ORDER BY t.relname,i.relname`)).rows;
  const constraints=(await client.query(`SELECT t.relname AS table_name,c.conname,c.contype,c.convalidated,pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' ORDER BY t.relname,c.conname`)).rows;
  const columns=(await client.query("SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")).rows;
  const storage=(await client.query(`SELECT relname,n_live_tup,n_dead_tup,last_autovacuum,last_autoanalyze,pg_relation_size(relid)::text AS table_bytes,pg_indexes_size(relid)::text AS index_bytes FROM pg_stat_user_tables ORDER BY relname`)).rows;
  const connections=(await client.query('SELECT numbackends FROM pg_stat_database WHERE datname=current_database()')).rows[0];
  await client.query('COMMIT');return {indexes,constraints,columns,storage,connections};
 }finally{await client.end();}
}
module.exports={audit};
if(require.main===module)audit(process.env.AUDIT_DATABASE_URL).then(value=>console.log(JSON.stringify(value,null,2))).catch(error=>{console.error('Database audit failed:',error.code||'configuration error');process.exitCode=1;});
