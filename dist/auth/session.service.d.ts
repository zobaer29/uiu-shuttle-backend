import { DatabaseService } from '../database.service';
export declare class SessionService {
    private readonly database;
    private readonly logger;
    constructor(database: DatabaseService);
    create(userId: string): Promise<{
        id: string;
        expires_at: Date;
    }>;
    revoke(user: {
        id: string;
        sessionId: string | null;
        tokenHash: string;
        exp: number;
    }): Promise<void>;
    pruneExpiredSecurityMetadata(): Promise<void>;
}
