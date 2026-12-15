import { Controller, Get, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { ThrottlerModule } from "@nestjs/throttler";
import { ScheduleModule } from "@nestjs/schedule";
import { APP_GUARD } from "@nestjs/core";
import { DatabaseModule } from './database.module';
import { SessionService } from './auth/session.service';
import { RouteAccessService } from './auth/route-access.service';
import { PgRateLimitStore } from './auth/rate-limit.store';
import { IdentityThrottlerGuard } from './auth/identity-throttler.guard';
import { AuthController } from "./auth.controller";
import { DatabaseService } from "./database.service";
import { ShuttleController } from "./shuttle.controller";
import { ShuttleGateway } from "./shuttle.gateway";
import { JwtStrategy } from "./auth/jwt.strategy";
import { JwtAuthGuard } from "./auth/jwt-auth.guard";
import { RolesGuard } from "./auth/roles.guard";
import { jwtSecret } from "./security-config";
import { Public } from "./auth/roles.decorator";

@Controller("health")
class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Public()
  @Get("ready")
  async ready() {
    await this.database.query("SELECT 1");
    return { status: "ready" };
  }

  @Public()
  @Get()
  getHealth() {
    return { status: "ok", service: "uiu-shuttle-backend", timestamp: new Date().toISOString() };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PassportModule.register({ defaultStrategy: "jwt" }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: jwtSecret(config),
        signOptions: { algorithm: "HS256", expiresIn: "2h" },
      }),
    }),
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      imports:[DatabaseModule],inject:[DatabaseService],
      useFactory:(database:DatabaseService)=>({throttlers:[{ttl:60000,limit:100}],storage:new PgRateLimitStore(database)}),
    }),
    ScheduleModule.forRoot(),
  ],
  controllers: [HealthController, AuthController, ShuttleController],
  providers: [
    SessionService, RouteAccessService, PgRateLimitStore,
    ShuttleGateway,
    JwtStrategy,
    JwtAuthGuard,
    RolesGuard,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: IdentityThrottlerGuard },
  ],
})
export class AppModule {}
