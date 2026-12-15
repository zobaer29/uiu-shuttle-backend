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
var SessionService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.SessionService = void 0;
const common_1 = require("@nestjs/common");
const schedule_1 = require("@nestjs/schedule");
const database_service_1 = require("../database.service");
let SessionService = SessionService_1 = class SessionService {
    database;
    logger = new common_1.Logger(SessionService_1.name);
    constructor(database) {
        this.database = database;
    }
    async create(userId) {
        const result = await this.database.query("INSERT INTO auth_sessions(user_id,expires_at) VALUES($1,now()+INTERVAL '2 hours') RETURNING id,expires_at", [userId]);
        return result.rows[0];
    }
    async revoke(user) {
        if (user.sessionId) {
            await this.database.query('UPDATE auth_sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2', [user.sessionId, user.id]);
        }
        else {
            await this.database.query('INSERT INTO auth_token_revocations(token_hash,expires_at) VALUES($1,to_timestamp($2)) ON CONFLICT DO NOTHING', [user.tokenHash, user.exp]);
        }
    }
    async pruneExpiredSecurityMetadata() {
        try {
            const result = await this.database.withMaintenanceLease(719284604, async (query) => {
                const counts = {};
                for (const table of ['auth_sessions', 'auth_token_revocations', 'rate_limit_counters']) {
                    const key = table === 'auth_sessions' ? 'id' : table === 'auth_token_revocations' ? 'token_hash' : 'key';
                    const safe = table === 'rate_limit_counters' ? ' AND (blocked_until IS NULL OR blocked_until<=now())' : '';
                    const lock = table === 'auth_token_revocations' ? '' : ' FOR UPDATE SKIP LOCKED';
                    let deleted = 0;
                    const tableStarted = Date.now();
                    for (let batch = 0; batch < 10 && Date.now() - tableStarted < 5000 / 3; batch++) {
                        const result = await query(`DELETE FROM ${table} WHERE expires_at<now()-INTERVAL '1 day' ${safe} AND ${key} IN (
              SELECT ${key} FROM ${table} WHERE expires_at<now()-INTERVAL '1 day' ${safe} ORDER BY expires_at LIMIT 10000 ${lock}
            )`);
                        deleted += result.rowCount ?? 0;
                        if ((result.rowCount ?? 0) < 10000)
                            break;
                    }
                    const probe = await query(`SELECT EXISTS(SELECT 1 FROM ${table} WHERE expires_at<now()-INTERVAL '1 day' ${safe} LIMIT 1) AS backlog`);
                    counts[table] = { deleted, backlog: probe.rows[0].backlog };
                }
                return counts;
            });
            this.logger.log(JSON.stringify({ job: 'security-metadata-retention', result: result ?? 'skipped-peer' }));
        }
        catch {
            this.logger.error('Security metadata cleanup failed; retry on next scheduled run');
        }
    }
};
exports.SessionService = SessionService;
__decorate([
    (0, schedule_1.Cron)(schedule_1.CronExpression.EVERY_HOUR, { waitForCompletion: true }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SessionService.prototype, "pruneExpiredSecurityMetadata", null);
exports.SessionService = SessionService = SessionService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [database_service_1.DatabaseService])
], SessionService);
//# sourceMappingURL=session.service.js.map