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
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const jwt_1 = require("@nestjs/jwt");
const passport_1 = require("@nestjs/passport");
const throttler_1 = require("@nestjs/throttler");
const schedule_1 = require("@nestjs/schedule");
const core_1 = require("@nestjs/core");
const database_module_1 = require("./database.module");
const session_service_1 = require("./auth/session.service");
const route_access_service_1 = require("./auth/route-access.service");
const rate_limit_store_1 = require("./auth/rate-limit.store");
const identity_throttler_guard_1 = require("./auth/identity-throttler.guard");
const auth_controller_1 = require("./auth.controller");
const database_service_1 = require("./database.service");
const shuttle_controller_1 = require("./shuttle.controller");
const shuttle_gateway_1 = require("./shuttle.gateway");
const jwt_strategy_1 = require("./auth/jwt.strategy");
const jwt_auth_guard_1 = require("./auth/jwt-auth.guard");
const roles_guard_1 = require("./auth/roles.guard");
const security_config_1 = require("./security-config");
const roles_decorator_1 = require("./auth/roles.decorator");
let HealthController = class HealthController {
    database;
    constructor(database) {
        this.database = database;
    }
    async ready() {
        await this.database.query("SELECT 1");
        return { status: "ready" };
    }
    getHealth() {
        return { status: "ok", service: "uiu-shuttle-backend", timestamp: new Date().toISOString() };
    }
};
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)("ready"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], HealthController.prototype, "ready", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], HealthController.prototype, "getHealth", null);
HealthController = __decorate([
    (0, common_1.Controller)("health"),
    __metadata("design:paramtypes", [database_service_1.DatabaseService])
], HealthController);
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            config_1.ConfigModule.forRoot({ isGlobal: true }),
            passport_1.PassportModule.register({ defaultStrategy: "jwt" }),
            jwt_1.JwtModule.registerAsync({
                imports: [config_1.ConfigModule],
                inject: [config_1.ConfigService],
                useFactory: (config) => ({
                    secret: (0, security_config_1.jwtSecret)(config),
                    signOptions: { algorithm: "HS256", expiresIn: "2h" },
                }),
            }),
            database_module_1.DatabaseModule,
            throttler_1.ThrottlerModule.forRootAsync({
                imports: [database_module_1.DatabaseModule], inject: [database_service_1.DatabaseService],
                useFactory: (database) => ({ throttlers: [{ ttl: 60000, limit: 100 }], storage: new rate_limit_store_1.PgRateLimitStore(database) }),
            }),
            schedule_1.ScheduleModule.forRoot(),
        ],
        controllers: [HealthController, auth_controller_1.AuthController, shuttle_controller_1.ShuttleController],
        providers: [
            session_service_1.SessionService, route_access_service_1.RouteAccessService, rate_limit_store_1.PgRateLimitStore,
            shuttle_gateway_1.ShuttleGateway,
            jwt_strategy_1.JwtStrategy,
            jwt_auth_guard_1.JwtAuthGuard,
            roles_guard_1.RolesGuard,
            { provide: core_1.APP_GUARD, useClass: jwt_auth_guard_1.JwtAuthGuard },
            { provide: core_1.APP_GUARD, useClass: roles_guard_1.RolesGuard },
            { provide: core_1.APP_GUARD, useClass: identity_throttler_guard_1.IdentityThrottlerGuard },
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map