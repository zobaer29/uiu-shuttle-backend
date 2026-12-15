import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { DatabaseService } from '../database.service';

type ThrottlerStorageRecord=Awaited<ReturnType<ThrottlerStorage['increment']>>;
@Injectable()
export class PgRateLimitStore implements ThrottlerStorage {
  constructor(private readonly database:DatabaseService) {}
  async increment(key:string,ttl:number,limit:number,blockDuration:number):Promise<ThrottlerStorageRecord> {
    try {
      const result=await this.database.query<ThrottlerStorageRecord>(`INSERT INTO rate_limit_counters AS c(key,hits,expires_at)
        VALUES($1,1,now()+$2*INTERVAL '1 millisecond') ON CONFLICT(key) DO UPDATE SET
        hits=CASE WHEN c.blocked_until>now() THEN c.hits WHEN c.expires_at<=now() THEN 1 ELSE c.hits+1 END,
        expires_at=CASE WHEN c.expires_at<=now() AND (c.blocked_until IS NULL OR c.blocked_until<=now()) THEN now()+$2*INTERVAL '1 millisecond' ELSE c.expires_at END,
        blocked_until=CASE WHEN c.blocked_until>now() THEN c.blocked_until WHEN c.expires_at<=now() THEN NULL
          WHEN c.hits+1>$3 THEN now()+$4*INTERVAL '1 millisecond' ELSE NULL END
        RETURNING hits AS "totalHits",GREATEST(0,ceil(extract(epoch FROM expires_at-now())))::int AS "timeToExpire",
        COALESCE(blocked_until>now(),false) AS "isBlocked",GREATEST(0,ceil(extract(epoch FROM blocked_until-now())))::int AS "timeToBlockExpire"`,[key,ttl,limit,blockDuration||ttl]);
      return result.rows[0];
    } catch { throw new ServiceUnavailableException('Rate limit service unavailable'); }
  }
}
