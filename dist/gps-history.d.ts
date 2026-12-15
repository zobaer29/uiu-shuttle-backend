export declare class HistoryQuery {
    from: string;
    to: string;
    limit?: number;
    before?: string;
}
export declare function historyParameters(query: HistoryQuery): {
    from: string;
    to: string;
    limit: number;
    cursor: {
        at: string;
        id: string;
    } | null;
};
export declare function readHistory(db: {
    query: (sql: string, values: unknown[]) => Promise<{
        rows: any[];
    }>;
}, table: 'trip_locations' | 'user_locations', id: string, query: HistoryQuery): Promise<{
    items: any[];
    nextCursor: string | null;
}>;
