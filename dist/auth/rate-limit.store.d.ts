import type { ThrottlerStorage } from '@nestjs/throttler';
import { DatabaseService } from '../database.service';
type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;
export declare class PgRateLimitStore implements ThrottlerStorage {
    private readonly database;
    constructor(database: DatabaseService);
    increment(key: string, ttl: number, limit: number, blockDuration: number): Promise<ThrottlerStorageRecord>;
}
export {};
