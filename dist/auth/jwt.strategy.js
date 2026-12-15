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
exports.JwtStrategy = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const jwt_1 = require("@nestjs/jwt");
const config_1 = require("@nestjs/config");
const passport_1 = require("@nestjs/passport");
const class_validator_1 = require("class-validator");
const database_service_1 = require("../database.service");
const security_config_1 = require("../security-config");
const passport_jwt_1 = require("passport-jwt");
let JwtStrategy = class JwtStrategy extends (0, passport_1.PassportStrategy)(passport_jwt_1.Strategy) {
    database;
    jwt;
    constructor(config, database, jwt) {
        super({
            jwtFromRequest: passport_jwt_1.ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false,
            passReqToCallback: true,
            algorithms: ['HS256'],
            secretOrKey: (0, security_config_1.jwtSecret)(config),
        });
        this.database = database;
        this.jwt = jwt;
    }
    async authenticateToken(token) {
        if (typeof token !== 'string' || token.length > 8192)
            throw new common_1.UnauthorizedException();
        let payload;
        try {
            payload = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
        }
        catch {
            throw new common_1.UnauthorizedException('Invalid or expired token');
        }
        return this.validate({ headers: { authorization: `Bearer ${token}` } }, payload);
    }
    async validate(request, payload) {
        const token = passport_jwt_1.ExtractJwt.fromAuthHeaderAsBearerToken()(request);
        if (!token)
            throw new common_1.UnauthorizedException();
        const tokenHash = (0, node_crypto_1.createHash)('sha256').update(token).digest('hex');
        return this.validateIdentity(payload, tokenHash);
    }
    async validateIdentity(payload, tokenHash) {
        const now = Math.floor(Date.now() / 1000);
        if (!payload || typeof payload !== 'object' || typeof payload.sub !== 'string' || !(0, class_validator_1.isUUID)(payload.sub) ||
            !['student', 'driver', 'admin'].includes(payload.role) ||
            !Number.isSafeInteger(payload.exp) || payload.exp <= now ||
            !Number.isSafeInteger(payload.iat) || payload.iat > now + 30 || payload.exp <= payload.iat || payload.exp - payload.iat > 7200 ||
            (payload.sid !== undefined && (typeof payload.sid !== 'string' || !(0, class_validator_1.isUUID)(payload.sid)))) {
            throw new common_1.UnauthorizedException('Invalid token payload');
        }
        const account = await this.database.query(`SELECT a.id FROM app_users a
       LEFT JOIN auth_sessions s ON s.id=$3::uuid AND s.user_id=a.id
       WHERE a.id=$1 AND a.role=$2 AND a.status='active'
         AND ($3::uuid IS NULL OR (s.revoked_at IS NULL AND s.expires_at>now() AND s.id IS NOT NULL))
         AND NOT EXISTS(SELECT 1 FROM auth_token_revocations r WHERE r.token_hash=$4 AND r.expires_at>now())`, [payload.sub, payload.role, payload.sid ?? null, tokenHash]);
        if (!account.rows[0])
            throw new common_1.UnauthorizedException("Account is no longer active");
        return {
            id: account.rows[0].id,
            sessionId: payload.sid ?? null, tokenHash, exp: payload.exp, claims: payload,
            role: payload.role,
            email: payload.email,
            universityId: payload.universityId,
            fullName: payload.fullName,
        };
    }
    async authorizedRecipients(entries, routeId) {
        if (!entries.length)
            return new Set();
        const rows = await this.database.query(`SELECT i.key FROM jsonb_to_recordset($1::jsonb)
        AS i(key text,user_id uuid,role text,sid uuid,token_hash text,exp bigint)
       JOIN app_users a ON a.id=i.user_id AND a.role=i.role AND a.status='active'
       LEFT JOIN auth_sessions s ON s.id=i.sid AND s.user_id=a.id
       WHERE i.exp>extract(epoch FROM now())
         AND (i.sid IS NULL OR (s.id IS NOT NULL AND s.revoked_at IS NULL AND s.expires_at>now()))
         AND NOT EXISTS(SELECT 1 FROM auth_token_revocations r WHERE r.token_hash=i.token_hash AND r.expires_at>now())
         AND ($2::uuid IS NULL OR EXISTS(SELECT 1 FROM routes r WHERE r.id=$2 AND (
           a.role='admin' OR (a.role='student' AND r.is_active) OR
           (a.role='driver' AND EXISTS(SELECT 1 FROM trips t WHERE t.route_id=r.id AND t.driver_id=a.id AND t.status='active')))))`, [JSON.stringify(entries.map(e => ({ key: e.key, user_id: e.claims.sub, role: e.claims.role, sid: e.claims.sid ?? null, token_hash: e.tokenHash, exp: e.claims.exp }))), routeId ?? null]);
        return new Set(rows.rows.map(row => row.key));
    }
};
exports.JwtStrategy = JwtStrategy;
exports.JwtStrategy = JwtStrategy = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService, database_service_1.DatabaseService, jwt_1.JwtService])
], JwtStrategy);
//# sourceMappingURL=jwt.strategy.js.map