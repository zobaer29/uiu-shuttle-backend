import type { Response } from 'express';
export declare class ListQuery {
    limit?: number;
    after?: string;
}
export declare function listPage(query: (sql: string, values: unknown[]) => Promise<{
    rows: any[];
}>, sql: string, values: unknown[], page: ListQuery, response?: Response): Promise<any[]>;
