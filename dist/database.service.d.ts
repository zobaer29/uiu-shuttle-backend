import { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
export declare class DatabaseService implements OnModuleDestroy, OnModuleInit {
    private readonly pool;
    private readonly logger;
    private readonly dbTarget;
    private readonly retention;
    constructor(config: ConfigService);
    query<T extends object>(text: string, values?: unknown[]): Promise<import("pg").QueryResult<T>>;
    onModuleInit(): Promise<void>;
    poolMetrics(): {
        total: number;
        idle: number;
        waiting: number;
        max: number;
    };
    withMaintenanceLease<T>(key: number, work: (query: (sql: string, values?: unknown[]) => Promise<any>) => Promise<T>): Promise<T | null>;
    pruneOldGpsData(): Promise<void>;
    onModuleDestroy(): Promise<void>;
}
