import { DatabaseService } from '../database.service';
export declare class RouteAccessService {
    private readonly database;
    constructor(database: DatabaseService);
    requireRoute(user: {
        id: string;
        role: string;
    }, routeId: string): Promise<void>;
    requireTrip(user: {
        id: string;
        role: string;
    }, tripId: string): Promise<void>;
}
