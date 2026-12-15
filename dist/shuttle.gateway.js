"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ShuttleGateway = void 0;
const websockets_1 = require("@nestjs/websockets");
const class_validator_1 = require("class-validator");
const node_crypto_1 = require("node:crypto");
const socket_io_1 = require("socket.io");
const security_config_1 = require("./security-config");
const jwt_strategy_1 = require("./auth/jwt.strategy");
const route_access_service_1 = require("./auth/route-access.service");
const rate_limit_store_1 = require("./auth/rate-limit.store");
let ShuttleGateway = class ShuttleGateway {
    identity;
    access;
    rates;
    server;
    sweep;
    constructor(identity, access, rates) {
        this.identity = identity;
        this.access = access;
        this.rates = rates;
    }
    afterInit(server) {
        server.use(async (socket, next) => {
            try {
                const user = await this.identity.authenticateToken(socket.handshake.auth?.token);
                const key = (0, node_crypto_1.createHash)('sha256').update(`socket-connect:${user.id}`).digest('hex');
                if ((await this.rates.increment(key, 60000, 60, 60000)).isBlocked)
                    throw new Error();
                socket.data.identity = user;
                next();
            }
            catch {
                next(new Error('Unauthorized or temporarily unavailable'));
            }
        });
        this.sweep = setInterval(() => { void this.revalidateConnections(); }, 5000);
        this.sweep.unref();
    }
    handleConnection(client) {
        const user = client.data.identity;
        if (!user) {
            client.disconnect(true);
            return;
        }
        client.data.expiryTimer = setTimeout(() => client.disconnect(true), Math.max(1, user.exp * 1000 - Date.now()));
        client.use(async (_packet, next) => {
            try {
                const key = (0, node_crypto_1.createHash)('sha256').update(`socket-messages:${user.id}`).digest('hex');
                if ((await this.rates.increment(key, 60000, 120, 60000)).isBlocked)
                    throw new Error();
                await this.identity.validateIdentity(user.claims, user.tokenHash);
                next();
            }
            catch {
                client.disconnect(true);
                next(new Error('Unauthorized or rate limited'));
            }
        });
    }
    handleDisconnect(client) { clearTimeout(client.data.expiryTimer); }
    onModuleDestroy() { if (this.sweep)
        clearInterval(this.sweep); }
    entries(clients) {
        return clients.filter(client => client.data.identity).map(client => ({ key: client.id, claims: client.data.identity.claims, tokenHash: client.data.identity.tokenHash }));
    }
    async revalidateConnections() {
        if (!this.server)
            return;
        const clients = [...this.server.sockets.values()];
        try {
            const valid = await this.identity.authorizedRecipients(this.entries(clients));
            for (const client of clients)
                if (!valid.has(client.id))
                    client.disconnect(true);
        }
        catch {
            for (const client of clients)
                client.disconnect(true);
        }
    }
    async handleJoinRoute(client, routeId) {
        try {
            if (typeof routeId !== 'string' || !(0, class_validator_1.isUUID)(routeId) || client.rooms.size >= 10)
                throw new Error();
            await this.access.requireRoute(client.data.identity, routeId);
            await client.join(`route_${routeId}`);
            return { status: 'joined', room: `route_${routeId}` };
        }
        catch {
            return { status: 'error', message: 'Route subscription is not permitted' };
        }
    }
    async handleLeaveRoute(client, routeId) {
        if (typeof routeId === 'string' && (0, class_validator_1.isUUID)(routeId)) {
            await client.leave(`route_${routeId}`);
            return { status: 'left', room: `route_${routeId}` };
        }
        return { status: 'error', message: 'Invalid route' };
    }
    async handleJoinAll(client) {
        if (client.data.identity?.role !== 'admin')
            return { status: 'error', message: 'Administrator role required' };
        await client.join('admin:all-routes');
        return { status: 'joined', room: 'admin:all-routes' };
    }
    async deliver(event, payload, volatile) {
        if (!this.server || !payload.routeId)
            return;
        const clients = [...this.server.sockets.values()].filter(client => client.rooms.has(`route_${payload.routeId}`) ||
            (client.data.identity?.role === 'admin' && client.rooms.has('admin:all-routes')));
        try {
            const valid = await this.identity.authorizedRecipients(this.entries(clients), payload.routeId);
            for (const client of clients) {
                if (!valid.has(client.id)) {
                    client.leave(`route_${payload.routeId}`);
                    continue;
                }
                if (volatile)
                    client.volatile.emit(event, payload);
                else
                    client.emit(event, payload);
            }
        }
        catch { }
    }
    async broadcastLocationUpdate(payload) {
        await this.deliver('shuttle:locationUpdate', payload, true);
    }
    async broadcastTripStatus(payload) {
        await this.deliver('shuttle:statusUpdate', payload, false);
    }
};
exports.ShuttleGateway = ShuttleGateway;
__decorate([
    (0, websockets_1.WebSocketServer)(),
    __metadata("design:type", socket_io_1.Namespace)
], ShuttleGateway.prototype, "server", void 0);
__decorate([
    (0, websockets_1.SubscribeMessage)('joinRoute'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [socket_io_1.Socket, String]),
    __metadata("design:returntype", Promise)
], ShuttleGateway.prototype, "handleJoinRoute", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('leaveRoute'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __param(1, (0, websockets_1.MessageBody)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [socket_io_1.Socket, String]),
    __metadata("design:returntype", Promise)
], ShuttleGateway.prototype, "handleLeaveRoute", null);
__decorate([
    (0, websockets_1.SubscribeMessage)('joinAllRoutes'),
    __param(0, (0, websockets_1.ConnectedSocket)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [socket_io_1.Socket]),
    __metadata("design:returntype", Promise)
], ShuttleGateway.prototype, "handleJoinAll", null);
exports.ShuttleGateway = ShuttleGateway = __decorate([
    (0, websockets_1.WebSocketGateway)({
        cors: { origin: (origin, callback) => callback(null, (0, security_config_1.allowedOrigin)(origin)) },
        allowRequest: (req, callback) => callback(null, (0, security_config_1.allowedOrigin)(req.headers.origin)),
        maxHttpBufferSize: 16384, namespace: '/shuttle-stream',
    }),
    __metadata("design:paramtypes", [jwt_strategy_1.JwtStrategy, route_access_service_1.RouteAccessService, rate_limit_store_1.PgRateLimitStore])
], ShuttleGateway);
//# sourceMappingURL=shuttle.gateway.js.map