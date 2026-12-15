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
Object.defineProperty(exports, "__esModule", { value: true });
exports.RouteAccessService = void 0;
const common_1 = require("@nestjs/common");
const database_service_1 = require("../database.service");
let RouteAccessService = class RouteAccessService {
    database;
    constructor(database) {
        this.database = database;
    }
    async requireRoute(user, routeId) {
        const result = await this.database.query(`SELECT id FROM routes r WHERE r.id=$1 AND (
      $2='admin' OR ($2='student' AND r.is_active) OR
      ($2='driver' AND EXISTS(SELECT 1 FROM trips t WHERE t.route_id=r.id AND t.driver_id=$3 AND t.status='active')))`, [routeId, user.role, user.id]);
        if (!result.rows[0])
            throw new common_1.ForbiddenException('Route subscription is not permitted');
    }
    async requireTrip(user, tripId) {
        const result = await this.database.query(`SELECT t.id FROM trips t JOIN routes r ON r.id=t.route_id WHERE t.id=$1 AND (
      $2='admin' OR (t.status='active' AND (($2='student' AND r.is_active) OR ($2='driver' AND t.driver_id=$3))))`, [tripId, user.role, user.id]);
        if (!result.rows[0])
            throw new common_1.ForbiddenException('Trip access is not permitted');
    }
};
exports.RouteAccessService = RouteAccessService;
exports.RouteAccessService = RouteAccessService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [database_service_1.DatabaseService])
], RouteAccessService);
//# sourceMappingURL=route-access.service.js.map