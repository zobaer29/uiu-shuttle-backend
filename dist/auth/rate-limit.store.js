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
Object.defineProperty(exports, "__esModule", { value: true });
exports.PgRateLimitStore = void 0;
const common_1 = require("@nestjs/common");
const database_service_1 = require("../database.service");
let PgRateLimitStore = class PgRateLimitStore {
    database;
    constructor(database) {
        this.database = database;
    }
    async increment(key, ttl, limit, blockDuration) {
        try {
            const result = await this.database.query(`INSERT INTO rate_limit_counters AS c(key,hits,expires_at)
        VALUES($1,1,now()+$2*INTERVAL '1 millisecond') ON CONFLICT(key) DO UPDATE SET
        hits=CASE WHEN c.blocked_until>now() THEN c.hits WHEN c.expires_at<=now() THEN 1 ELSE c.hits+1 END,
        expires_at=CASE WHEN c.expires_at<=now() AND (c.blocked_until IS NULL OR c.blocked_until<=now()) THEN now()+$2*INTERVAL '1 millisecond' ELSE c.expires_at END,
        blocked_until=CASE WHEN c.blocked_until>now() THEN c.blocked_until WHEN c.expires_at<=now() THEN NULL
          WHEN c.hits+1>$3 THEN now()+$4*INTERVAL '1 millisecond' ELSE NULL END
        RETURNING hits AS "totalHits",GREATEST(0,ceil(extract(epoch FROM expires_at-now())))::int AS "timeToExpire",
        COALESCE(blocked_until>now(),false) AS "isBlocked",GREATEST(0,ceil(extract(epoch FROM blocked_until-now())))::int AS "timeToBlockExpire"`, [key, ttl, limit, blockDuration || ttl]);
            return result.rows[0];
        }
        catch {
            throw new common_1.ServiceUnavailableException('Rate limit service unavailable');
        }
    }
};
exports.PgRateLimitStore = PgRateLimitStore;
exports.PgRateLimitStore = PgRateLimitStore = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [database_service_1.DatabaseService])
], PgRateLimitStore);
//# sourceMappingURL=rate-limit.store.js.map