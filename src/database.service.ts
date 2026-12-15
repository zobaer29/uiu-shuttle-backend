import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron, CronExpression } from "@nestjs/schedule";
import { Pool } from "pg";
import {retentionPolicy,runGpsRetention} from "./retention";

@Injectable()
export class DatabaseService implements OnModuleDestroy, OnModuleInit {
  private readonly pool: Pool;
  private readonly logger = new Logger(DatabaseService.name);
  private readonly dbTarget: string;
  private readonly retention=retentionPolicy();

  constructor(config: ConfigService) {
    const target = config.get<string>("DB_TARGET")?.toLowerCase() || "neon";
    this.dbTarget = target;

    let connectionString = config.get<string>("DATABASE_URL");
    if (target === "local" && config.get<string>("LOCAL_DATABASE_URL")) {
      connectionString = config.get<string>("LOCAL_DATABASE_URL");
    } else if (target === "neon" && config.get<string>("NEON_DATABASE_URL")) {
      connectionString = config.get<string>("NEON_DATABASE_URL");
    }

    if (!connectionString) {
      throw new Error(`Database connection string for target '${target}' is required`);
    }

    let url: URL;
    try { url = new URL(connectionString); } catch {
      throw new Error("Invalid database connection configuration");
    }
    const isSsl = config.get<string>("DB_SSL") !== "disable" && (
      (
        url.searchParams.has("sslmode") || url.hostname.endsWith("neon.tech") ||
        config.get<string>("NODE_ENV") === "production"));
    // URL TLS parameters otherwise override the verified TLS options in node-postgres.
    for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"]) url.searchParams.delete(key);
    connectionString = url.toString();

    this.pool = new Pool({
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

  query<T extends object>(text: string, values: unknown[] = []) {
    if (this.pool.waitingCount >= 200) throw new ServiceUnavailableException("Database is busy. Please retry shortly.");
    return this.pool.query<T>(text, values);
  }

  async onModuleInit() {
    try {
      // Test database connectivity
      await this.pool.query("SELECT 1");
      this.logger.log(`Database connection established successfully [Mode: ${this.dbTarget.toUpperCase()}].`);
    } catch (err: any) {
      this.logger.error("Database connection failed; refusing to start");
      throw new Error("Database connection failed");
    }
  }

  poolMetrics(){return {total:this.pool.totalCount,idle:this.pool.idleCount,waiting:this.pool.waitingCount,max:this.pool.options.max};}

  async withMaintenanceLease<T>(key:number,work:(query:(sql:string,values?:unknown[])=>Promise<any>)=>Promise<T>):Promise<T|null>{
    if(this.pool.waitingCount>0){this.logger.warn('Maintenance skipped: database pool has waiting requests');return null;}
    const client=await this.pool.connect();let transaction=false,destroy=false;
    try{
      // Transaction-scoped locks work through transaction-pooling proxies too.
      await client.query('BEGIN');transaction=true;
      const locked=(await client.query('SELECT pg_try_advisory_xact_lock($1) AS locked',[key])).rows[0].locked;
      if(!locked){await client.query('ROLLBACK');transaction=false;return null;}
      await client.query("SET LOCAL statement_timeout='5s'");
      const result=await work((sql,values)=>client.query(sql,values));
      await client.query('COMMIT');transaction=false;return result;
    }catch(error){
      if(transaction)try{await client.query('ROLLBACK');}catch{destroy=true;}
      throw error;
    }finally{client.release(destroy);}
  }

  @Cron('0 */5 * * * *',{timeZone:'Asia/Dhaka',waitForCompletion:true})
  async pruneOldGpsData(){
    try{
      const result=await this.withMaintenanceLease(719284603,query=>runGpsRetention(query,this.retention));
      this.logger.log(JSON.stringify({job:'gps-retention',result:result??'skipped-peer',pool:this.poolMetrics()}));
    }catch{this.logger.error('GPS retention failed; rollback attempted; safe to retry; history is preserved in observe mode');}
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
