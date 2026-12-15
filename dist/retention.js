"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.gpsTables = void 0;
exports.retentionPolicy = retentionPolicy;
exports.runGpsRetention = runGpsRetention;
function retentionPolicy(env = process.env) {
    const mode = env.GPS_RETENTION_MODE ?? 'observe';
    const days = Number(env.GPS_RETENTION_DAYS ?? 30);
    const batches = Number(env.GPS_RETENTION_BATCHES ?? 20);
    if (!['observe', 'delete'].includes(mode) || !Number.isInteger(days) || days < 1 || days > 3650 || !Number.isInteger(batches) || batches < 1 || batches > 100)
        throw new Error('Invalid GPS retention configuration');
    if (mode === 'delete' && !env.GPS_RETENTION_APPROVAL?.trim())
        throw new Error('GPS deletion requires an explicit institutional approval reference');
    return { mode, days, batches, batchSize: 5000, timeBudgetMs: 5000 };
}
exports.gpsTables = ['trip_locations', 'user_locations', 'trip_latest_locations', 'user_latest_locations'];
async function runGpsRetention(query, policy, now) {
    const cutoff = now === undefined ? (await query("SELECT (clock_timestamp()-$1*INTERVAL '1 day')::text AS cutoff", [policy.days])).rows[0].cutoff : new Date(now - policy.days * 86400000).toISOString();
    const started = Date.now(), tables = {};
    for (const table of exports.gpsTables) {
        const key = table === 'trip_latest_locations' ? 'trip_id' : table === 'user_latest_locations' ? 'user_id' : 'id';
        let deleted = 0;
        const tableStarted = Date.now();
        if (policy.mode === 'delete')
            for (let batch = 0; batch < policy.batches && Date.now() - tableStarted < policy.timeBudgetMs / exports.gpsTables.length; batch++) {
                const result = await query(`DELETE FROM ${table} WHERE recorded_at<$1 AND ${key} IN (
    SELECT ${key} FROM ${table} WHERE recorded_at<$1 ORDER BY recorded_at LIMIT $2 FOR UPDATE SKIP LOCKED
   )`, [cutoff, policy.batchSize]);
                deleted += result.rowCount ?? 0;
                if ((result.rowCount ?? 0) < policy.batchSize)
                    break;
            }
        const probe = await query(`SELECT EXISTS(SELECT 1 FROM ${table} WHERE recorded_at<$1 LIMIT 1) AS expired`, [cutoff]);
        tables[table] = { deleted, hasExpired: probe.rows[0].expired };
    }
    return { mode: policy.mode, cutoff, elapsedMs: Date.now() - started, tables };
}
//# sourceMappingURL=retention.js.map