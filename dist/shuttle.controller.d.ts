import type { Response } from "express";
import { DatabaseService } from "./database.service";
import { RouteAccessService } from './auth/route-access.service';
import { HistoryQuery } from "./gps-history";
import { ListQuery } from "./pagination";
import { ShuttleGateway } from "./shuttle.gateway";
declare class ActiveTripQuery extends ListQuery {
    routeId?: string;
}
declare class RouteDto {
    routeNumber: number;
    name: string;
    originName: string;
    destinationName: string;
    isActive?: boolean;
}
declare class AssignmentDto {
    driverId: string;
    busId: string;
    routeId: string;
    direction: "outbound" | "return";
}
declare class DriverDto {
    universityId: string;
    email: string;
    fullName: string;
    password: string;
    phone?: string;
}
declare class TripDto {
    routeId: string;
    busId: string;
    driverId: string;
    direction: "outbound" | "return";
}
declare class LocationDto {
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
}
declare class StudentLocationDto extends LocationDto {
    studentId: string;
}
declare class BusDto {
    registrationNumber: string;
    displayName?: string;
    capacity: number;
}
declare class ScheduleDto {
    routeId: string;
    direction: "outbound" | "return";
    departureTime: string;
}
export declare class ShuttleController {
    private readonly database;
    private readonly shuttleGateway;
    private readonly access;
    private cachedActiveTrips;
    private activeTripsPending;
    private cacheVersion;
    private invalidateTrips;
    private readonly CACHE_TTL_MS;
    constructor(database: DatabaseService, shuttleGateway: ShuttleGateway, access: RouteAccessService);
    root(): {
        status: string;
        service: string;
        version: string;
        timestamp: string;
    };
    routes(query?: ListQuery, response?: Response): Promise<any[]>;
    manageRoutes(): Promise<object[]>;
    createRoute(route: RouteDto): Promise<object>;
    updateRoute(id: string, route: RouteDto): Promise<object>;
    deleteRoute(id: string): Promise<object>;
    schedules(query?: ListQuery, response?: Response): Promise<any[]>;
    getSchedulePdfInfo(): any;
    getSchedulePdf(res: Response): void;
    uploadSchedulePdf(file: Express.Multer.File, req: any): {
        url: string;
        title: string;
        filename: string;
        originalName: string;
        size: number;
        mimeType: string;
        uploadedAt: string;
        uploadedBy: any;
        success: boolean;
        message: string;
    };
    deleteSchedulePdf(): {
        success: boolean;
        message: string;
    };
    createSchedule(schedule: ScheduleDto): Promise<object>;
    deleteSchedule(id: string): Promise<object>;
    contacts(query?: ListQuery, response?: Response): Promise<any[]>;
    activeTrips(req: any, query?: ActiveTripQuery, response?: Response): Promise<any[]>;
    private getActiveTripSnapshot;
    drivers(query?: ListQuery, response?: Response): Promise<any[]>;
    students(query?: ListQuery, response?: Response): Promise<any[]>;
    studentHistory(id: string, query: HistoryQuery): Promise<{
        items: any[];
        nextCursor: string | null;
    }>;
    tripHistory(id: string, query: HistoryQuery, req: any): Promise<{
        items: any[];
        nextCursor: string | null;
    }>;
    studentLocation(studentId: string, req: any): Promise<object>;
    recordStudentLocation(location: StudentLocationDto, req: any): Promise<object>;
    buses(query?: ListQuery, response?: Response): Promise<any[]>;
    createBus(bus: BusDto): Promise<object>;
    reportSummary(query?: ListQuery, response?: Response): Promise<any[]>;
    createDriver(driver: DriverDto): Promise<object>;
    assignments(req: any, query?: ListQuery, response?: Response): Promise<any[]>;
    assign(body: AssignmentDto): Promise<object>;
    unassign(id: string): Promise<object>;
    currentTrip(req: any): Promise<{
        trip: object;
    }>;
    startTrip(trip: TripDto, req: any): Promise<{
        id: string;
        route_id: string;
        bus_id: string;
        driver_id: string;
        direction: string;
        status: string;
        started_at: string;
    }>;
    endTrip(tripId: string, req: any): Promise<{
        id: string;
        route_id: string;
        status: "completed";
        started_at: string;
        ended_at: string;
    }>;
    cancelTrip(tripId: string, req: any): Promise<{
        id: string;
        route_id: string;
        status: "cancelled";
        started_at: string;
        ended_at: string;
    }>;
    recordLocation(tripId: string, location: LocationDto, req: any): Promise<{
        id: string;
        trip_id: string;
        latitude: string;
        longitude: string;
        accuracy_meters: string | null;
        recorded_at: string;
    }>;
    latestLocation(tripId: string, req: any): Promise<object>;
}
export {};
