export declare function retentionPolicy(env?: NodeJS.ProcessEnv): {
    mode: string;
    days: number;
    batches: number;
    batchSize: number;
    timeBudgetMs: number;
};
export declare const gpsTables: readonly ["trip_locations", "user_locations", "trip_latest_locations", "user_latest_locations"];
export declare function runGpsRetention(query: (sql: string, values?: unknown[]) => Promise<{
    rowCount: number | null;
    rows: any[];
}>, policy: ReturnType<typeof retentionPolicy>, now?: number): Promise<{
    mode: string;
    cutoff: any;
    elapsedMs: number;
    tables: Record<string, {
        deleted: number;
        hasExpired: boolean;
    }>;
}>;
