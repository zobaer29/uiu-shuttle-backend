import { OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { OnModuleDestroy } from '@nestjs/common';
import { Namespace, Socket } from 'socket.io';
import { JwtStrategy } from './auth/jwt.strategy';
import { RouteAccessService } from './auth/route-access.service';
import { PgRateLimitStore } from './auth/rate-limit.store';
export declare class ShuttleGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
    private readonly identity;
    private readonly access;
    private readonly rates;
    server: Namespace;
    private sweep?;
    constructor(identity: JwtStrategy, access: RouteAccessService, rates: PgRateLimitStore);
    afterInit(server: Namespace): void;
    handleConnection(client: Socket): void;
    handleDisconnect(client: Socket): void;
    onModuleDestroy(): void;
    private entries;
    private revalidateConnections;
    handleJoinRoute(client: Socket, routeId: string): Promise<{
        status: string;
        room: string;
        message?: undefined;
    } | {
        status: string;
        message: string;
        room?: undefined;
    }>;
    handleLeaveRoute(client: Socket, routeId: string): Promise<{
        status: string;
        room: string;
        message?: undefined;
    } | {
        status: string;
        message: string;
        room?: undefined;
    }>;
    handleJoinAll(client: Socket): Promise<{
        status: string;
        message: string;
        room?: undefined;
    } | {
        status: string;
        room: string;
        message?: undefined;
    }>;
    private deliver;
    broadcastLocationUpdate(payload: {
        tripId: string;
        routeId?: string;
        latitude: number;
        longitude: number;
        accuracyMeters?: number | null;
        recordedAt: string;
    }): Promise<void>;
    broadcastTripStatus(payload: {
        tripId: string;
        routeId?: string;
        status: 'active' | 'completed' | 'cancelled';
    }): Promise<void>;
}
