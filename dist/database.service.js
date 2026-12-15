"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var DatabaseService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.DatabaseService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const schedule_1 = require("@nestjs/schedule");
const pg_1 = require("pg");
const retention_1 = require("./retention");
let DatabaseService = DatabaseService_1 = class DatabaseService {
    pool;
    logger = new common_1.Logger(DatabaseService_1.name);
    dbTarget;
    retention = (0, retention_1.retentionPolicy)();
    constructor(config) {
        const target = config.get("DB_TARGET")?.toLowerCase() || "neon";
        this.dbTarget = target;
        let connectionString = config.get("DATABASE_URL");
        if (target === "local" && config.get("LOCAL_DATABASE_URL")) {
            connectionString = config.get("LOCAL_DATABASE_URL");
        }
        else if (target === "neon" && config.get("NEON_DATABASE_URL")) {
            connectionString = config.get("NEON_DATABASE_URL");
        }
        if (!connectionString) {
            throw new Error(`Database connection string for target '${target}' is required`);
        }
        let url;
        try {
            url = new URL(connectionString);
        }
        catch {
            throw new Error("Invalid database connection configuration");
        }
        const isSsl = config.get("DB_SSL") !== "disable" && ((url.searchParams.has("sslmode") || url.hostname.endsWith("neon.tech") ||
            config.get("NODE_ENV") === "production"));
        for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"])
            url.searchParams.delete(key);
        connectionString = url.toString();
        this.pool = new pg_1.Pool({
            connectionString,
            ssl: isSsl ? { rejectUnauthorized: true } : undefined,
            max: Math.max(1, Math.min(100, Number(config.get("DB_POOL_MAX", "20")) || 20)),
            statement_timeout: 10000,
            query_timeout: 12000,
            idle_in_transaction_session_timeout: 10000,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 10000,
        });
        this.pool.on("error", () => this.logger.error("Unexpected idle database connection error"));
    }
    query(text, values = []) {
        if (this.pool.waitingCount >= 200)
            throw new common_1.ServiceUnavailableException("Database is busy. Please retry shortly.");
        return this.pool.query(text, values);
    }
    async onModuleInit() {
        try {
            await this.pool.query("SELECT 1");
            this.logger.log(`Database connection established successfully [Mode: ${this.dbTarget.toUpperCase()}].`);
        }
        catch (err) {
            this.logger.error("Database connection failed; refusing to start");
            throw new Error("Database connection failed");
        }
    }
    poolMetrics() { return { total: this.pool.totalCount, idle: this.pool.idleCount, waiting: this.pool.waitingCount, max: this.pool.options.max }; }
    async withMaintenanceLease(key, work) {
        if (this.pool.waitingCount > 0) {
            this.logger.warn('Maintenance skipped: database pool has waiting requests');
            return null;
        }
        const client = await this.pool.connect();
        let transaction = false, destroy = false;
        try {
            await client.query('BEGIN');
            transaction = true;
            const locked = (await client.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [key])).rows[0].locked;
            if (!locked) {
                await client.query('ROLLBACK');
                transaction = false;
                return null;
            }
            await client.query("SET LOCAL statement_timeout='5s'");
            const result = await work((sql, values) => client.query(sql, values));
            await client.query('COMMIT');
            transaction = false;
            return result;
        }
        catch (error) {
            if (transaction)
                try {
                    await client.query('ROLLBACK');
                }
                catch {
                    destroy = true;
                }
            throw error;
        }
        finally {
            client.release(destroy);
        }
    }
    async pruneOldGpsData() {
        try {
            const result = await this.withMaintenanceLease(719284603, query => (0, retention_1.runGpsRetention)(query, this.retention));
            this.logger.log(JSON.stringify({ job: 'gps-retention', result: result ?? 'skipped-peer', pool: this.poolMetrics() }));
        }
        catch {
            this.logger.error('GPS retention failed; rollback attempted; safe to retry; history is preserved in observe mode');
        }
    }
    async onModuleDestroy() {
        await this.pool.end();
    }
};
exports.DatabaseService = DatabaseService;
__decorate([
    (0, schedule_1.Cron)('0 */5 * * * *', { timeZone: 'Asia/Dhaka', waitForCompletion: true }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], DatabaseService.prototype, "pruneOldGpsData", null);
exports.DatabaseService = DatabaseService = DatabaseService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], DatabaseService);
//# sourceMappingURL=database.service.js.map