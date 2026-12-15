import { Injectable,Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';

@Injectable()
export class SessionService {
  private readonly logger=new Logger(SessionService.name);
  constructor(private readonly database: DatabaseService) {}
  async create(userId: string) {
    const result = await this.database.query<{id:string;expires_at:Date}>(
      "INSERT INTO auth_sessions(user_id,expires_at) VALUES($1,now()+INTERVAL '2 hours') RETURNING id,expires_at", [userId]);
    return result.rows[0];
  }
  async revoke(user: {id:string;sessionId:string|null;tokenHash:string;exp:number}) {
    if (user.sessionId) {
      await this.database.query('UPDATE auth_sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2', [user.sessionId,user.id]);
    } else {
      await this.database.query('INSERT INTO auth_token_revocations(token_hash,expires_at) VALUES($1,to_timestamp($2)) ON CONFLICT DO NOTHING',[user.tokenHash,user.exp]);
    }
  }
  @Cron(CronExpression.EVERY_HOUR, {waitForCompletion:true})
  async pruneExpiredSecurityMetadata() {
    // Preserve the Phase 1.1 policy: expired metadata plus a one-day safety margin.
    // Operational occupancy, assignments and migration history have no deletion policy.
    try{
      const result=await this.database.withMaintenanceLease(719284604,async query=>{
        const counts:Record<string,{deleted:number;backlog:boolean}>={};
        for(const table of ['auth_sessions','auth_token_revocations','rate_limit_counters']){
          const key=table==='auth_sessions'?'id':table==='auth_token_revocations'?'token_hash':'key';
          const safe=table==='rate_limit_counters'?' AND (blocked_until IS NULL OR blocked_until<=now())':'';
          const lock=table==='auth_token_revocations'?'':' FOR UPDATE SKIP LOCKED';
          let deleted=0;const tableStarted=Date.now();
          for(let batch=0;batch<10&&Date.now()-tableStarted<5000/3;batch++){
            const result=await query(`DELETE FROM ${table} WHERE expires_at<now()-INTERVAL '1 day' ${safe} AND ${key} IN (
              SELECT ${key} FROM ${table} WHERE expires_at<now()-INTERVAL '1 day' ${safe} ORDER BY expires_at LIMIT 10000 ${lock}
            )`);
            deleted+=result.rowCount??0;if((result.rowCount??0)<10000)break;
          }
          const probe=await query(`SELECT EXISTS(SELECT 1 FROM ${table} WHERE expires_at<now()-INTERVAL '1 day' ${safe} LIMIT 1) AS backlog`);
          counts[table]={deleted,backlog:probe.rows[0].backlog};
        }
        return counts;
      });
      this.logger.log(JSON.stringify({job:'security-metadata-retention',result:result??'skipped-peer'}));
    }catch{this.logger.error('Security metadata cleanup failed; retry on next scheduled run');}
  }
}
