import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { isUUID } from 'class-validator';
import { DatabaseService } from '../database.service';
import { jwtSecret } from '../security-config';
import { ExtractJwt, Strategy } from 'passport-jwt';

export interface JwtPayload {
  sub: string;
  sid?: string;
  exp: number;
  iat: number;
  role: 'student' | 'driver' | 'admin';
  email: string | null;
  universityId: string | null;
  fullName: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private readonly database: DatabaseService, private readonly jwt: JwtService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      passReqToCallback: true,
      algorithms: ['HS256'],
      secretOrKey: jwtSecret(config),
    });
  }

  async authenticateToken(token: string) {
    if (typeof token !== 'string' || token.length > 8192) throw new UnauthorizedException();
    let payload: JwtPayload;
    try { payload = await this.jwt.verifyAsync<JwtPayload>(token, {algorithms:['HS256']}); }
    catch { throw new UnauthorizedException('Invalid or expired token'); }
    return this.validate({headers:{authorization:`Bearer ${token}`}} as Request, payload);
  }

  async validate(request: Request, payload: JwtPayload) {
    const token = ExtractJwt.fromAuthHeaderAsBearerToken()(request);
    if (!token) throw new UnauthorizedException();
    const tokenHash = createHash('sha256').update(token).digest('hex');
    return this.validateIdentity(payload, tokenHash);
  }

  async validateIdentity(payload: JwtPayload, tokenHash: string) {
    const now = Math.floor(Date.now() / 1000);
    if (!payload || typeof payload !== 'object' || typeof payload.sub !== 'string' || !isUUID(payload.sub) ||
        !['student', 'driver', 'admin'].includes(payload.role) ||
        !Number.isSafeInteger(payload.exp) || payload.exp <= now ||
        !Number.isSafeInteger(payload.iat) || payload.iat > now + 30 || payload.exp <= payload.iat || payload.exp - payload.iat > 7200 ||
        (payload.sid !== undefined && (typeof payload.sid !== 'string' || !isUUID(payload.sid)))) {
      throw new UnauthorizedException('Invalid token payload');
    }
    const account = await this.database.query<{ id: string }>(
      `SELECT a.id FROM app_users a
       LEFT JOIN auth_sessions s ON s.id=$3::uuid AND s.user_id=a.id
       WHERE a.id=$1 AND a.role=$2 AND a.status='active'
         AND ($3::uuid IS NULL OR (s.revoked_at IS NULL AND s.expires_at>now() AND s.id IS NOT NULL))
         AND NOT EXISTS(SELECT 1 FROM auth_token_revocations r WHERE r.token_hash=$4 AND r.expires_at>now())`,
      [payload.sub,payload.role,payload.sid??null,tokenHash],
    );
    if (!account.rows[0]) throw new UnauthorizedException("Account is no longer active");
    return {
      id: account.rows[0].id,
      sessionId: payload.sid ?? null, tokenHash, exp:payload.exp, claims:payload,
      role: payload.role,
      email: payload.email,
      universityId: payload.universityId,
      fullName: payload.fullName,
    };
  }
  async authorizedRecipients(entries: {key:string;claims:JwtPayload;tokenHash:string}[], routeId?:string) {
    if (!entries.length) return new Set<string>();
    const rows=await this.database.query<{key:string}>(
      `SELECT i.key FROM jsonb_to_recordset($1::jsonb)
        AS i(key text,user_id uuid,role text,sid uuid,token_hash text,exp bigint)
       JOIN app_users a ON a.id=i.user_id AND a.role=i.role AND a.status='active'
       LEFT JOIN auth_sessions s ON s.id=i.sid AND s.user_id=a.id
       WHERE i.exp>extract(epoch FROM now())
         AND (i.sid IS NULL OR (s.id IS NOT NULL AND s.revoked_at IS NULL AND s.expires_at>now()))
         AND NOT EXISTS(SELECT 1 FROM auth_token_revocations r WHERE r.token_hash=i.token_hash AND r.expires_at>now())
         AND ($2::uuid IS NULL OR EXISTS(SELECT 1 FROM routes r WHERE r.id=$2 AND (
           a.role='admin' OR (a.role='student' AND r.is_active) OR
           (a.role='driver' AND EXISTS(SELECT 1 FROM trips t WHERE t.route_id=r.id AND t.driver_id=a.id AND t.status='active')))))`,
      [JSON.stringify(entries.map(e=>({key:e.key,user_id:e.claims.sub,role:e.claims.role,sid:e.claims.sid??null,token_hash:e.tokenHash,exp:e.claims.exp}))),routeId??null]);
    return new Set(rows.rows.map(row=>row.key));
  }

}

