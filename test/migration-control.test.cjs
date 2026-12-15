const {test}=require('node:test'),assert=require('node:assert/strict');
const {hasTransactionControl}=require('../scripts/migrate.cjs');
test('migration runner allows procedural blocks and rejects top-level transaction control',()=>{
 for(const sql of ['BEGIN; SELECT 1; COMMIT;', 'SELECT 1; COMMIT;', '-- $$\nBEGIN;\n-- $$', '/* outer /* nested */ end */ START TRANSACTION;', 'SELECT 1; END;', 'ABORT;', "PREPARE TRANSACTION 'x';"])assert.equal(hasTransactionControl(sql),true,sql);
 for(const sql of ["DO $$ BEGIN PERFORM 1; END $$;", "CREATE FUNCTION demo() RETURNS void LANGUAGE plpgsql AS $body$ BEGIN RETURN; END $body$;", "SELECT 'BEGIN;', \\\"COMMIT\\\";", '-- BEGIN;\nSELECT 1;', '/* BEGIN; */ SELECT 1;'])assert.equal(hasTransactionControl(sql),false,sql);
});
