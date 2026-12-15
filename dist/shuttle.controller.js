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
exports.ShuttleController = void 0;
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const fs = require("fs");
const path = require("path");
const class_validator_1 = require("class-validator");
const bcryptjs_1 = require("bcryptjs");
const database_service_1 = require("./database.service");
const roles_decorator_1 = require("./auth/roles.decorator");
const route_access_service_1 = require("./auth/route-access.service");
const gps_history_1 = require("./gps-history");
const pagination_1 = require("./pagination");
const shuttle_gateway_1 = require("./shuttle.gateway");
class ActiveTripQuery extends pagination_1.ListQuery {
    routeId;
}
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], ActiveTripQuery.prototype, "routeId", void 0);
class RouteDto {
    routeNumber;
    name;
    originName;
    destinationName;
    isActive;
}
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(999),
    __metadata("design:type", Number)
], RouteDto.prototype, "routeNumber", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], RouteDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], RouteDto.prototype, "originName", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], RouteDto.prototype, "destinationName", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], RouteDto.prototype, "isActive", void 0);
class AssignmentDto {
    driverId;
    busId;
    routeId;
    direction;
}
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], AssignmentDto.prototype, "driverId", void 0);
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], AssignmentDto.prototype, "busId", void 0);
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], AssignmentDto.prototype, "routeId", void 0);
__decorate([
    (0, class_validator_1.IsIn)(["outbound", "return"]),
    __metadata("design:type", String)
], AssignmentDto.prototype, "direction", void 0);
class DriverDto {
    universityId;
    email;
    fullName;
    password;
    phone;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(50),
    (0, class_validator_1.MinLength)(2),
    __metadata("design:type", String)
], DriverDto.prototype, "universityId", void 0);
__decorate([
    (0, class_validator_1.MaxLength)(255),
    (0, class_validator_1.IsEmail)(),
    __metadata("design:type", String)
], DriverDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(255),
    (0, class_validator_1.MinLength)(2),
    __metadata("design:type", String)
], DriverDto.prototype, "fullName", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(255),
    (0, class_validator_1.MinLength)(8),
    (0, class_validator_1.IsByteLength)(8, 72),
    __metadata("design:type", String)
], DriverDto.prototype, "password", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(50),
    __metadata("design:type", String)
], DriverDto.prototype, "phone", void 0);
class TripDto {
    routeId;
    busId;
    driverId;
    direction;
}
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], TripDto.prototype, "routeId", void 0);
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], TripDto.prototype, "busId", void 0);
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], TripDto.prototype, "driverId", void 0);
__decorate([
    (0, class_validator_1.IsIn)(["outbound", "return"]),
    __metadata("design:type", String)
], TripDto.prototype, "direction", void 0);
class LocationDto {
    latitude;
    longitude;
    accuracyMeters;
}
__decorate([
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    (0, class_validator_1.IsLatitude)(),
    __metadata("design:type", Number)
], LocationDto.prototype, "latitude", void 0);
__decorate([
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    (0, class_validator_1.IsLongitude)(),
    __metadata("design:type", Number)
], LocationDto.prototype, "longitude", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(999999.99),
    __metadata("design:type", Number)
], LocationDto.prototype, "accuracyMeters", void 0);
class StudentLocationDto extends LocationDto {
    studentId;
}
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], StudentLocationDto.prototype, "studentId", void 0);
class BusDto {
    registrationNumber;
    displayName;
    capacity;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    (0, class_validator_1.MinLength)(2),
    __metadata("design:type", String)
], BusDto.prototype, "registrationNumber", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], BusDto.prototype, "displayName", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(1000),
    __metadata("design:type", Number)
], BusDto.prototype, "capacity", void 0);
class ScheduleDto {
    routeId;
    direction;
    departureTime;
}
__decorate([
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], ScheduleDto.prototype, "routeId", void 0);
__decorate([
    (0, class_validator_1.IsIn)(["outbound", "return"]),
    __metadata("design:type", String)
], ScheduleDto.prototype, "direction", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.Matches)(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?(?![\s\S])/),
    __metadata("design:type", String)
], ScheduleDto.prototype, "departureTime", void 0);
let ShuttleController = class ShuttleController {
    database;
    shuttleGateway;
    access;
    cachedActiveTrips = null;
    activeTripsPending = null;
    cacheVersion = 0;
    invalidateTrips() {
        this.cacheVersion++;
        this.cachedActiveTrips = null;
        this.activeTripsPending = null;
    }
    CACHE_TTL_MS = 5000;
    constructor(database, shuttleGateway, access) {
        this.database = database;
        this.shuttleGateway = shuttleGateway;
        this.access = access;
    }
    root() {
        return {
            status: "online",
            service: "UIU Shuttle Tracker Backend API",
            version: "1.0.0",
            timestamp: new Date().toISOString(),
        };
    }
    routes(query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT id, route_number, name, origin_name, destination_name, is_active
         FROM routes WHERE is_active = TRUE `, [], query, response);
    }
    async manageRoutes() {
        return (await this.database.query(`SELECT id, route_number, name, origin_name, destination_name, is_active
         FROM routes
         ORDER BY route_number ASC, created_at ASC`)).rows;
    }
    async createRoute(route) {
        const created = (await this.database.query(`INSERT INTO routes (route_number, name, origin_name, destination_name, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, route_number, name, origin_name, destination_name, is_active`, [
            route.routeNumber,
            route.name.trim(),
            route.originName.trim(),
            route.destinationName.trim(),
            route.isActive ?? true,
        ])).rows[0];
        this.invalidateTrips();
        return created;
    }
    async updateRoute(id, route) {
        if (route.isActive === false) {
            const active = await this.database.query(`SELECT 1 FROM trips WHERE route_id = $1 AND status = 'active' LIMIT 1`, [id]);
            if (active.rows.length) {
                throw new common_1.ConflictException("End or cancel active trips on this route before deactivating it");
            }
        }
        const updated = (await this.database.query(`UPDATE routes
         SET route_number = $2,
             name = $3,
             origin_name = $4,
             destination_name = $5,
             is_active = COALESCE($6, is_active)
         WHERE id = $1
         RETURNING id, route_number, name, origin_name, destination_name, is_active`, [
            id,
            route.routeNumber,
            route.name.trim(),
            route.originName.trim(),
            route.destinationName.trim(),
            route.isActive ?? null,
        ])).rows[0];
        if (!updated)
            throw new common_1.NotFoundException("Route not found");
        this.invalidateTrips();
        return updated;
    }
    async deleteRoute(id) {
        try {
            const deleted = (await this.database.query(`DELETE FROM routes WHERE id = $1 RETURNING id`, [id])).rows[0];
            if (!deleted)
                throw new common_1.NotFoundException("Route not found");
            this.invalidateTrips();
            return deleted;
        }
        catch (error) {
            if (error.code === "23503") {
                throw new common_1.ConflictException("Remove active or assigned driver assignments on this route before deleting it");
            }
            throw error;
        }
    }
    schedules(query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT schedules.id, schedules.direction, schedules.departure_time,
                routes.id AS route_id, routes.name AS route_name
         FROM schedules JOIN routes ON routes.id = schedules.route_id
         WHERE schedules.is_active = TRUE
         `, [], query, response);
    }
    getSchedulePdfInfo() {
        const filePath = path.join(process.cwd(), "uploads", "time-schedule-of-shuttle-services.pdf");
        const metaPath = path.join(process.cwd(), "uploads", "schedule-metadata.json");
        if (!fs.existsSync(filePath)) {
            return { exists: false };
        }
        if (fs.existsSync(metaPath)) {
            try {
                const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
                return { exists: true, ...meta, url: "/schedules/pdf" };
            }
            catch {
            }
        }
        const stat = fs.statSync(filePath);
        return {
            exists: true,
            title: "Time Schedule of Shuttle Services",
            filename: "time-schedule-of-shuttle-services.pdf",
            size: stat.size,
            mimeType: "application/pdf",
            uploadedAt: stat.mtime.toISOString(),
            url: "/schedules/pdf",
        };
    }
    getSchedulePdf(res) {
        const filePath = path.join(process.cwd(), "uploads", "time-schedule-of-shuttle-services.pdf");
        if (!fs.existsSync(filePath)) {
            throw new common_1.HttpException("Schedule PDF not found", common_1.HttpStatus.NOT_FOUND);
        }
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", 'inline; filename="time-schedule-of-shuttle-services.pdf"');
        res.setHeader("Cache-Control", "no-cache");
        const stream = fs.createReadStream(filePath);
        stream.once('error', () => {
            if (res.headersSent) {
                res.destroy();
                return;
            }
            res.removeHeader('Content-Disposition');
            res.status(503).json({ statusCode: 503, message: 'Service unavailable', error: 'Service Unavailable' });
        });
        stream.pipe(res);
    }
    uploadSchedulePdf(file, req) {
        if (!file || file.buffer.subarray(0, 5).toString() !== "%PDF-") {
            throw new common_1.HttpException("No PDF file provided", common_1.HttpStatus.BAD_REQUEST);
        }
        const uploadsDir = path.join(process.cwd(), "uploads");
        if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
        }
        const targetPath = path.join(uploadsDir, "time-schedule-of-shuttle-services.pdf");
        fs.writeFileSync(targetPath, file.buffer);
        const meta = {
            title: "Time Schedule of Shuttle Services",
            filename: "time-schedule-of-shuttle-services.pdf",
            originalName: file.originalname,
            size: file.size,
            mimeType: file.mimetype,
            uploadedAt: new Date().toISOString(),
            uploadedBy: req.user?.fullName ?? "Admin",
        };
        fs.writeFileSync(path.join(uploadsDir, "schedule-metadata.json"), JSON.stringify(meta, null, 2));
        this.shuttleGateway.server?.emit("schedule:pdfUpdated", {
            ...meta,
            url: "/schedules/pdf",
        });
        return {
            success: true,
            message: "Time Schedule PDF uploaded successfully",
            ...meta,
            url: "/schedules/pdf",
        };
    }
    deleteSchedulePdf() {
        const filePath = path.join(process.cwd(), "uploads", "time-schedule-of-shuttle-services.pdf");
        const metaPath = path.join(process.cwd(), "uploads", "schedule-metadata.json");
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
        if (fs.existsSync(metaPath)) {
            fs.unlinkSync(metaPath);
        }
        this.shuttleGateway.server?.emit("schedule:pdfUpdated", { exists: false });
        return { success: true, message: "Schedule PDF deleted" };
    }
    async createSchedule(schedule) {
        const result = await this.database.query(`INSERT INTO schedules (route_id, direction, departure_time, is_active)
       VALUES ($1, $2, $3, TRUE)
       RETURNING id, route_id, direction, departure_time, is_active`, [schedule.routeId, schedule.direction, schedule.departureTime]);
        this.shuttleGateway.server?.emit("schedule:updated");
        return result.rows[0];
    }
    async deleteSchedule(id) {
        const result = await this.database.query(`DELETE FROM schedules WHERE id = $1 RETURNING id`, [id]);
        this.shuttleGateway.server?.emit("schedule:updated");
        return result.rows[0] ?? null;
    }
    contacts(query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT id, label, phone_number, description, is_emergency
         FROM service_contacts WHERE is_active = TRUE `, [], query, response);
    }
    async activeTrips(req, query = {}, response) {
        if (query.routeId)
            await this.access.requireRoute(req.user, query.routeId);
        if (query.limit || query.after) {
            const rows = await (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT t.id,t.driver_id,t.route_id,t.direction,t.status,t.started_at,t.capacity,t.passenger_count,t.occupancy_version,
        r.name AS route_name,b.display_name,b.registration_number,l.latitude,l.longitude,l.accuracy_meters,l.recorded_at
        FROM trips t JOIN routes r ON r.id=t.route_id JOIN buses b ON b.id=t.bus_id LEFT JOIN trip_latest_locations l ON l.trip_id=t.id
        WHERE t.status='active' AND ($3::uuid IS NULL OR t.route_id=$3)
        AND ($1='admin' OR ($1='student' AND r.is_active) OR ($1='driver' AND t.driver_id=$2))`, [req.user.role, req.user.id, query.routeId ?? null], query, response);
            return rows.map(({ driver_id, ...trip }) => req.user.role === 'student' ? trip : { ...trip, driver_id });
        }
        const trips = await this.getActiveTripSnapshot();
        return trips.filter(trip => (!query.routeId || trip.route_id === query.routeId) && (req.user.role === 'admin' || (req.user.role === 'student' && trip.route_is_active) ||
            (req.user.role === 'driver' && trip.driver_id === req.user.id)))
            .map(({ route_is_active, driver_id, ...trip }) => req.user.role === 'student' ? trip : { ...trip, driver_id });
    }
    async getActiveTripSnapshot() {
        const now = Date.now();
        if (this.cachedActiveTrips && now - this.cachedActiveTrips.timestamp < this.CACHE_TTL_MS) {
            return this.cachedActiveTrips.data;
        }
        if (this.activeTripsPending)
            return this.activeTripsPending;
        const version = this.cacheVersion;
        const pending = this.database
            .query(`SELECT trips.id, trips.driver_id, trips.route_id, trips.direction, trips.status, trips.started_at,
                trips.capacity, trips.passenger_count, trips.occupancy_version,
                routes.name AS route_name, routes.is_active AS route_is_active, buses.display_name, buses.registration_number,
                latest.latitude, latest.longitude, latest.accuracy_meters, latest.recorded_at
         FROM trips
         JOIN routes ON routes.id = trips.route_id
         JOIN buses ON buses.id = trips.bus_id
         LEFT JOIN trip_latest_locations latest ON latest.trip_id=trips.id
         WHERE trips.status = 'active'
         ORDER BY trips.started_at DESC LIMIT 1001`)
            .then((result) => {
            if (result.rows.length > 1000)
                throw new common_1.HttpException('Active fleet exceeds legacy snapshot limit; request a paginated snapshot', 413);
            return result.rows;
        });
        this.activeTripsPending = pending;
        try {
            const rows = await pending;
            if (version === this.cacheVersion)
                this.cachedActiveTrips = { data: rows, timestamp: Date.now() };
            return rows;
        }
        finally {
            if (this.activeTripsPending === pending)
                this.activeTripsPending = null;
        }
    }
    drivers(query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT id, university_id, full_name, email, phone, status
         FROM app_users WHERE role = 'driver' `, [], query, response);
    }
    students(query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT id, university_id, full_name, email
         FROM app_users WHERE role = 'student' AND status = 'active'
         `, [], query, response);
    }
    studentHistory(id, query) {
        return (0, gps_history_1.readHistory)(this.database, 'user_locations', id, query);
    }
    async tripHistory(id, query, req) {
        await this.access.requireTrip(req.user, id);
        return (0, gps_history_1.readHistory)(this.database, 'trip_locations', id, query);
    }
    studentLocation(studentId, req) {
        if (req.user?.role === "student" && req.user.id !== studentId) {
            throw new common_1.ForbiddenException("You can only access your own location data");
        }
        return this.database
            .query(`SELECT id, user_id, latitude, longitude, accuracy_meters, recorded_at
         FROM user_latest_locations WHERE user_id = $1`, [studentId])
            .then((result) => result.rows[0] ?? null);
    }
    recordStudentLocation(location, req) {
        if (req.user?.role === "student" && req.user.id !== location.studentId) {
            throw new common_1.ForbiddenException("You cannot post location on behalf of another user");
        }
        return this.database
            .query(`INSERT INTO user_locations (user_id, latitude, longitude, accuracy_meters)
         SELECT id, $2, $3, $4 FROM app_users
         WHERE id = $1 AND role = 'student' AND status = 'active'
         RETURNING id, user_id, latitude, longitude, accuracy_meters, recorded_at`, [
            location.studentId,
            location.latitude,
            location.longitude,
            location.accuracyMeters ?? null,
        ])
            .then((result) => result.rows[0] ?? null);
    }
    buses(query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT id, registration_number, display_name, capacity, is_active
         FROM buses `, [], query, response);
    }
    createBus(bus) {
        return this.database
            .query(`INSERT INTO buses (registration_number, display_name, capacity)
         VALUES ($1, $2, $3)
         RETURNING id, registration_number, display_name, capacity, is_active`, [bus.registrationNumber, bus.displayName ?? null, bus.capacity])
            .then((result) => result.rows[0]);
    }
    reportSummary(query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT r.id,r.name AS route_name,COALESCE(s.trip_count,0)::text AS trip_count
      FROM routes r LEFT JOIN route_trip_totals s ON s.route_id=r.id`, [], query, response);
    }
    async createDriver(driver) {
        const passwordHash = await (0, bcryptjs_1.hash)(driver.password, 12);
        return this.database
            .query(`INSERT INTO app_users (role, university_id, email, password_hash, full_name, phone, status)
         VALUES ('driver', $1, $2, $3, $4, $5, 'active')
         RETURNING id, university_id, email, full_name, phone, status`, [
            driver.universityId,
            driver.email,
            passwordHash,
            driver.fullName,
            driver.phone ?? null,
        ])
            .then((result) => result.rows[0]);
    }
    async assignments(req, query = {}, response) {
        return (0, pagination_1.listPage)((sql, values) => this.database.query(sql, values), `SELECT a.id,a.driver_id,a.bus_id,a.route_id,a.direction,a.is_active,a.created_at,r.name AS route_name,b.registration_number,b.capacity
      FROM driver_assignments a JOIN routes r ON r.id=a.route_id JOIN buses b ON b.id=a.bus_id
      WHERE ($1='admin' OR a.driver_id=$2) AND a.is_active`, [req.user.role, req.user.id], query, response);
    }
    async assign(body) {
        return (await this.database.query(`INSERT INTO driver_assignments(driver_id,bus_id,route_id,direction)
      VALUES($1,$2,$3,$4) RETURNING *`, [body.driverId, body.busId, body.routeId, body.direction])).rows[0];
    }
    async unassign(id) {
        try {
            return (await this.database.query('UPDATE driver_assignments SET is_active=false WHERE id=$1 RETURNING id', [id])).rows[0] ?? null;
        }
        catch (error) {
            if (error.code === '23505')
                throw new common_1.ConflictException('Complete or cancel the active trip before deactivating its assignment');
            throw error;
        }
    }
    async currentTrip(req) {
        return { trip: (await this.database.query(`SELECT t.id,t.driver_id,t.route_id,t.bus_id,t.direction,t.status,t.started_at,t.ended_at,t.assignment_id,t.capacity,t.passenger_count,t.occupancy_version,r.name AS route_name FROM trips t JOIN routes r ON r.id=t.route_id
      WHERE t.driver_id=$1 AND t.status='active'`, [req.user.id])).rows[0] ?? null };
    }
    startTrip(trip, req) {
        if (req.user?.role === "driver" && req.user.id !== trip.driverId) {
            throw new common_1.ForbiddenException("Drivers can only start their own assigned trips");
        }
        return this.database
            .query(`SELECT id, route_id, bus_id, driver_id, direction, status, started_at
         FROM trips
         WHERE status = 'active' AND (bus_id = $1 OR driver_id = $2)
         ORDER BY started_at DESC LIMIT 1`, [trip.busId, trip.driverId])
            .then(async (activeResult) => {
            if (activeResult.rows[0]) {
                const existing = activeResult.rows[0];
                if (existing.driver_id !== trip.driverId || existing.bus_id !== trip.busId || existing.route_id !== trip.routeId || existing.direction !== trip.direction) {
                    throw new common_1.ConflictException('Driver or bus already has an active trip');
                }
                return existing;
            }
            const newTrip = await this.database
                .query(`INSERT INTO trips (route_id, bus_id, driver_id, direction, status, started_at)
             SELECT $1, $2, $3, $4, 'active', now()
             WHERE EXISTS (SELECT 1 FROM app_users WHERE id = $3 AND role = 'driver' AND status = 'active')
               AND EXISTS (SELECT 1 FROM routes WHERE id = $1 AND is_active)
               AND EXISTS (SELECT 1 FROM buses WHERE id = $2 AND is_active)
             RETURNING id, route_id, bus_id, driver_id, direction, status, started_at`, [trip.routeId, trip.busId, trip.driverId, trip.direction])
                .then((result) => result.rows[0]);
            if (!newTrip)
                throw new common_1.ConflictException("Driver, bus or route is unavailable");
            this.invalidateTrips();
            await this.shuttleGateway.broadcastTripStatus({
                tripId: newTrip.id,
                routeId: newTrip.route_id,
                status: "active",
            });
            return newTrip;
        }).catch((error) => {
            if (error.code === '42501')
                throw new common_1.ForbiddenException('No authorized assignment for this driver, bus, route and direction');
            if (error.code === '23505')
                throw new common_1.ConflictException('Driver or bus already has an active trip');
            throw error;
        });
    }
    async endTrip(tripId, req) {
        const updated = await this.database
            .query(`UPDATE trips SET status = 'completed', ended_at = now()
         WHERE id = $1 AND status = 'active' AND ($2::text = 'admin' OR driver_id = $3::uuid)
         RETURNING id, route_id, status, started_at, ended_at`, [tripId, req.user.role, req.user.id])
            .then((result) => result.rows[0] ?? null);
        if (!updated)
            throw new common_1.ForbiddenException("Active trip is not owned by this driver");
        if (updated) {
            this.invalidateTrips();
            await this.shuttleGateway.broadcastTripStatus({
                tripId,
                routeId: updated.route_id,
                status: "completed",
            });
        }
        return updated;
    }
    async cancelTrip(tripId, req) {
        const updated = await this.database
            .query(`UPDATE trips SET status = 'cancelled', ended_at = now()
         WHERE id = $1 AND status = 'active' AND ($2::text = 'admin' OR driver_id = $3::uuid)
         RETURNING id, route_id, status, started_at, ended_at`, [tripId, req.user.role, req.user.id])
            .then((result) => result.rows[0] ?? null);
        if (!updated)
            throw new common_1.ForbiddenException("Active trip is not owned by this driver");
        if (updated) {
            this.invalidateTrips();
            await this.shuttleGateway.broadcastTripStatus({
                tripId,
                routeId: updated.route_id,
                status: "cancelled",
            });
        }
        return updated;
    }
    async recordLocation(tripId, location, req) {
        const recorded = await this.database
            .query(`WITH authorized_trip AS MATERIALIZED (
           SELECT id FROM trips
           WHERE id = $1 AND status = 'active' AND ($5::text = 'admin' OR driver_id = $6::uuid)
           FOR SHARE
         )
         INSERT INTO trip_locations (trip_id, latitude, longitude, accuracy_meters)
         SELECT id, $2, $3, $4 FROM authorized_trip
         RETURNING id, trip_id, latitude, longitude, accuracy_meters, recorded_at`, [
            tripId,
            location.latitude,
            location.longitude,
            location.accuracyMeters ?? null,
            req.user.role, req.user.id,
        ])
            .then((result) => result.rows[0]);
        if (!recorded)
            throw new common_1.ForbiddenException("Active trip is not owned by this driver");
        const trip = await this.database
            .query(`SELECT route_id FROM trips WHERE id = $1 LIMIT 1`, [tripId])
            .then((res) => res.rows[0]);
        await this.shuttleGateway.broadcastLocationUpdate({
            tripId,
            routeId: trip?.route_id,
            latitude: Number(location.latitude),
            longitude: Number(location.longitude),
            accuracyMeters: location.accuracyMeters ?? null,
            recordedAt: recorded.recorded_at,
        });
        return recorded;
    }
    async latestLocation(tripId, req) {
        await this.access.requireTrip(req.user, tripId);
        return this.database
            .query(`SELECT id, trip_id, latitude, longitude, accuracy_meters, recorded_at
         FROM trip_latest_locations WHERE trip_id = $1`, [tripId])
            .then((result) => result.rows[0] ?? null);
    }
};
exports.ShuttleController = ShuttleController;
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "root", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)("routes"),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [pagination_1.ListQuery, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "routes", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Get)("routes/manage"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "manageRoutes", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Post)("routes"),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [RouteDto]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "createRoute", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Put)("routes/:id"),
    __param(0, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, RouteDto]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "updateRoute", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Delete)("routes/:id"),
    __param(0, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "deleteRoute", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)("schedules"),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [pagination_1.ListQuery, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "schedules", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)("schedules/pdf/info"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "getSchedulePdfInfo", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)("schedules/pdf"),
    __param(0, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "getSchedulePdf", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Post)("schedules/pdf"),
    (0, common_1.UseInterceptors)((0, platform_express_1.FileInterceptor)("file", {
        limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 0 },
        fileFilter: (_req, file, cb) => {
            if (file.mimetype === "application/pdf" && file.originalname.toLowerCase().endsWith(".pdf")) {
                cb(null, true);
            }
            else {
                cb(new common_1.HttpException("Only PDF files are allowed", common_1.HttpStatus.BAD_REQUEST), false);
            }
        },
    })),
    __param(0, (0, common_1.UploadedFile)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "uploadSchedulePdf", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Delete)("schedules/pdf"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "deleteSchedulePdf", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Post)("schedules"),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ScheduleDto]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "createSchedule", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Delete)("schedules/:id"),
    __param(0, (0, common_1.Param)("id", new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "deleteSchedule", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)("contacts"),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [pagination_1.ListQuery, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "contacts", null);
__decorate([
    (0, roles_decorator_1.Roles)('student', 'driver', 'admin'),
    (0, common_1.Get)('trips/active'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, ActiveTripQuery, Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "activeTrips", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Get)("drivers"),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [pagination_1.ListQuery, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "drivers", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Get)("students"),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [pagination_1.ListQuery, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "students", null);
__decorate([
    (0, roles_decorator_1.Roles)('admin'),
    (0, common_1.Get)('students/:studentId/locations/history'),
    __param(0, (0, common_1.Param)('studentId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, gps_history_1.HistoryQuery]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "studentHistory", null);
__decorate([
    (0, roles_decorator_1.Roles)('admin'),
    (0, common_1.Get)('trips/:tripId/locations/history'),
    __param(0, (0, common_1.Param)('tripId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Query)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, gps_history_1.HistoryQuery, Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "tripHistory", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin", "student"),
    (0, common_1.Get)("students/:studentId/location"),
    __param(0, (0, common_1.Param)("studentId", new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "studentLocation", null);
__decorate([
    (0, roles_decorator_1.Roles)("student", "admin"),
    (0, common_1.Post)("students/location"),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [StudentLocationDto, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "recordStudentLocation", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, common_1.Get)("buses"),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [pagination_1.ListQuery, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "buses", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Post)("buses"),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [BusDto]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "createBus", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Get)("reports/summary"),
    __param(0, (0, common_1.Query)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [pagination_1.ListQuery, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "reportSummary", null);
__decorate([
    (0, roles_decorator_1.Roles)("admin"),
    (0, common_1.Post)("drivers"),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [DriverDto]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "createDriver", null);
__decorate([
    (0, roles_decorator_1.Roles)('driver', 'admin'),
    (0, common_1.Get)('assignments'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, pagination_1.ListQuery, Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "assignments", null);
__decorate([
    (0, roles_decorator_1.Roles)('admin'),
    (0, common_1.Post)('assignments'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [AssignmentDto]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "assign", null);
__decorate([
    (0, roles_decorator_1.Roles)('admin'),
    (0, common_1.Delete)('assignments/:id'),
    __param(0, (0, common_1.Param)('id', new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "unassign", null);
__decorate([
    (0, roles_decorator_1.Roles)('driver'),
    (0, common_1.Get)('trips/current'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "currentTrip", null);
__decorate([
    (0, roles_decorator_1.Roles)("driver", "admin"),
    (0, common_1.Post)("trips"),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [TripDto, Object]),
    __metadata("design:returntype", void 0)
], ShuttleController.prototype, "startTrip", null);
__decorate([
    (0, roles_decorator_1.Roles)("driver", "admin"),
    (0, common_1.Put)("trips/:tripId/end"),
    __param(0, (0, common_1.Param)("tripId", new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "endTrip", null);
__decorate([
    (0, roles_decorator_1.Roles)("driver", "admin"),
    (0, common_1.Put)("trips/:tripId/cancel"),
    __param(0, (0, common_1.Param)("tripId", new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "cancelTrip", null);
__decorate([
    (0, roles_decorator_1.Roles)("driver", "admin"),
    (0, common_1.Post)("trips/:tripId/location"),
    __param(0, (0, common_1.Param)("tripId", new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, LocationDto, Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "recordLocation", null);
__decorate([
    (0, roles_decorator_1.Roles)('student', 'driver', 'admin'),
    (0, common_1.Get)("trips/:tripId/location"),
    __param(0, (0, common_1.Param)("tripId", new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ShuttleController.prototype, "latestLocation", null);
exports.ShuttleController = ShuttleController = __decorate([
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [database_service_1.DatabaseService,
        shuttle_gateway_1.ShuttleGateway,
        route_access_service_1.RouteAccessService])
], ShuttleController);
//# sourceMappingURL=shuttle.controller.js.map