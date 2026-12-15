import {
  Body,
  ConflictException,
  ParseUUIDPipe,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Query,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import * as fs from "fs";
import * as path from "path";
import type { Response } from "express";
import {
  IsBoolean,
  IsEmail,
  IsByteLength,
  IsUUID,
  MaxLength,
  Max,
  Matches,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from "class-validator";
import { hash } from "bcryptjs";
import { DatabaseService } from "./database.service";
import { Public, Roles } from "./auth/roles.decorator";
import { RouteAccessService } from './auth/route-access.service';
import {HistoryQuery,readHistory} from "./gps-history";
import {ListQuery,listPage} from "./pagination";
import { ShuttleGateway } from "./shuttle.gateway";

class ActiveTripQuery extends ListQuery {
  @IsOptional()
  @IsUUID()
  routeId?:string;
}

class RouteDto {
  @IsInt()
  @Min(1)
  @Max(999)
  routeNumber!: number;

  @IsString()
  @MinLength(2)
  @MaxLength(255)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(255)
  originName!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(255)
  destinationName!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class AssignmentDto {
  @IsUUID() driverId!:string;
  @IsUUID() busId!:string;
  @IsUUID() routeId!:string;
  @IsIn(["outbound","return"]) direction!:"outbound"|"return";
}

class DriverDto {
  @IsString()
  @MaxLength(50)
  @MinLength(2)
  universityId!: string;

  @MaxLength(255)
  @IsEmail()
  email!: string;

  @IsString()
  @MaxLength(255)
  @MinLength(2)
  fullName!: string;

  @IsString()
  @MaxLength(255)
  @MinLength(8)
  @IsByteLength(8, 72)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;
}

class TripDto {
  @IsUUID()
  routeId!: string;

  @IsUUID()
  busId!: string;

  @IsUUID()
  driverId!: string;

  @IsIn(["outbound", "return"])
  direction!: "outbound" | "return";
}

class LocationDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLatitude()
  latitude!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLongitude()
  longitude!: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(999999.99)
  accuracyMeters?: number;
}

class StudentLocationDto extends LocationDto {
  @IsUUID()
  studentId!: string;
}

class BusDto {
  @IsString()
  @MaxLength(100)
  @MinLength(2)
  registrationNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  displayName?: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  capacity!: number;
}

class ScheduleDto {
  @IsUUID()
  routeId!: string;

  @IsIn(["outbound", "return"])
  direction!: "outbound" | "return";

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?(?![\s\S])/)
  departureTime!: string;
}

@Controller()
export class ShuttleController {
  private cachedActiveTrips: { data: any[]; timestamp: number } | null = null;
  private activeTripsPending: Promise<any[]> | null = null;
  private cacheVersion = 0;
  private invalidateTrips() {
    this.cacheVersion++;
    this.cachedActiveTrips = null;
    this.activeTripsPending = null;
  }
  private readonly CACHE_TTL_MS = 5000; // 5-second in-memory cache to handle traffic spikes

  constructor(
    private readonly database: DatabaseService,
    private readonly shuttleGateway: ShuttleGateway,
    private readonly access: RouteAccessService,
  ) {}

  @Public()
  @Get()
  root() {
    return {
      status: "online",
      service: "UIU Shuttle Tracker Backend API",
      version: "1.0.0",
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get("routes")
  routes(@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT id, route_number, name, origin_name, destination_name, is_active
         FROM routes WHERE is_active = TRUE `,[],query,response);
  }

  @Roles("admin")
  @Get("routes/manage")
  async manageRoutes() {
    return (
      await this.database.query(
        `SELECT id, route_number, name, origin_name, destination_name, is_active
         FROM routes
         ORDER BY route_number ASC, created_at ASC`,
      )
    ).rows;
  }

  @Roles("admin")
  @Post("routes")
  async createRoute(@Body() route: RouteDto) {
    const created = (
      await this.database.query(
        `INSERT INTO routes (route_number, name, origin_name, destination_name, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, route_number, name, origin_name, destination_name, is_active`,
        [
          route.routeNumber,
          route.name.trim(),
          route.originName.trim(),
          route.destinationName.trim(),
          route.isActive ?? true,
        ],
      )
    ).rows[0];
    this.invalidateTrips();
    return created;
  }

  @Roles("admin")
  @Put("routes/:id")
  async updateRoute(@Param("id", new ParseUUIDPipe()) id: string, @Body() route: RouteDto) {
    if (route.isActive === false) {
      const active = await this.database.query(
        `SELECT 1 FROM trips WHERE route_id = $1 AND status = 'active' LIMIT 1`,
        [id],
      );
      if (active.rows.length) {
        throw new ConflictException("End or cancel active trips on this route before deactivating it");
      }
    }
    const updated = (
      await this.database.query(
        `UPDATE routes
         SET route_number = $2,
             name = $3,
             origin_name = $4,
             destination_name = $5,
             is_active = COALESCE($6, is_active)
         WHERE id = $1
         RETURNING id, route_number, name, origin_name, destination_name, is_active`,
        [
          id,
          route.routeNumber,
          route.name.trim(),
          route.originName.trim(),
          route.destinationName.trim(),
          route.isActive ?? null,
        ],
      )
    ).rows[0];
    if (!updated) throw new NotFoundException("Route not found");
    this.invalidateTrips();
    return updated;
  }

  @Roles("admin")
  @Delete("routes/:id")
  async deleteRoute(@Param("id", new ParseUUIDPipe()) id: string) {
    try {
      const deleted = (
        await this.database.query(`DELETE FROM routes WHERE id = $1 RETURNING id`, [id])
      ).rows[0];
      if (!deleted) throw new NotFoundException("Route not found");
      this.invalidateTrips();
      return deleted;
    } catch (error) {
      if ((error as { code?: string }).code === "23503") {
        throw new ConflictException(
          "Remove active or assigned driver assignments on this route before deleting it",
        );
      }
      throw error;
    }
  }

  @Public()
  @Get("schedules")
  schedules(@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT schedules.id, schedules.direction, schedules.departure_time,
                routes.id AS route_id, routes.name AS route_name
         FROM schedules JOIN routes ON routes.id = schedules.route_id
         WHERE schedules.is_active = TRUE
         `,[],query,response);
  }

  @Public()
  @Get("schedules/pdf/info")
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
      } catch {
        // Fallback to stat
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

  @Public()
  @Get("schedules/pdf")
  getSchedulePdf(@Res() res: Response) {
    const filePath = path.join(process.cwd(), "uploads", "time-schedule-of-shuttle-services.pdf");
    if (!fs.existsSync(filePath)) {
      throw new HttpException("Schedule PDF not found", HttpStatus.NOT_FOUND);
    }

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'inline; filename="time-schedule-of-shuttle-services.pdf"');
    res.setHeader("Cache-Control", "no-cache");
    const stream = fs.createReadStream(filePath);
    stream.once('error', () => {
      if (res.headersSent) { res.destroy(); return; }
      res.removeHeader('Content-Disposition');
      res.status(503).json({ statusCode: 503, message: 'Service unavailable', error: 'Service Unavailable' });
    });
    stream.pipe(res);
  }

  @Roles("admin")
  @Post("schedules/pdf")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 0 },
      fileFilter: (_req, file, cb) => {
        if (file.mimetype === "application/pdf" && file.originalname.toLowerCase().endsWith(".pdf")) {
          cb(null, true);
        } else {
          cb(new HttpException("Only PDF files are allowed", HttpStatus.BAD_REQUEST), false);
        }
      },
    }),
  )
  uploadSchedulePdf(@UploadedFile() file: Express.Multer.File, @Req() req: any) {
    if (!file || file.buffer.subarray(0, 5).toString() !== "%PDF-") {
      throw new HttpException("No PDF file provided", HttpStatus.BAD_REQUEST);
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

  @Roles("admin")
  @Delete("schedules/pdf")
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

  @Roles("admin")
  @Post("schedules")
  async createSchedule(@Body() schedule: ScheduleDto) {
    const result = await this.database.query(
      `INSERT INTO schedules (route_id, direction, departure_time, is_active)
       VALUES ($1, $2, $3, TRUE)
       RETURNING id, route_id, direction, departure_time, is_active`,
      [schedule.routeId, schedule.direction, schedule.departureTime],
    );
    this.shuttleGateway.server?.emit("schedule:updated");
    return result.rows[0];
  }

  @Roles("admin")
  @Delete("schedules/:id")
  async deleteSchedule(@Param("id", new ParseUUIDPipe()) id: string) {
    const result = await this.database.query(
      `DELETE FROM schedules WHERE id = $1 RETURNING id`,
      [id],
    );
    this.shuttleGateway.server?.emit("schedule:updated");
    return result.rows[0] ?? null;
  }

  @Public()
  @Get("contacts")
  contacts(@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT id, label, phone_number, description, is_emergency
         FROM service_contacts WHERE is_active = TRUE `,[],query,response);
  }

  @Roles('student','driver','admin')
  @Get('trips/active')
  async activeTrips(@Req() req:any,@Query() query:ActiveTripQuery={},@Res({passthrough:true}) response?:Response) {
    if(query.routeId)await this.access.requireRoute(req.user,query.routeId);
    if(query.limit||query.after){
      const rows=await listPage((sql,values)=>this.database.query(sql,values),`SELECT t.id,t.driver_id,t.route_id,t.direction,t.status,t.started_at,t.capacity,t.passenger_count,t.occupancy_version,
        r.name AS route_name,b.display_name,b.registration_number,l.latitude,l.longitude,l.accuracy_meters,l.recorded_at
        FROM trips t JOIN routes r ON r.id=t.route_id JOIN buses b ON b.id=t.bus_id LEFT JOIN trip_latest_locations l ON l.trip_id=t.id
        WHERE t.status='active' AND ($3::uuid IS NULL OR t.route_id=$3)
        AND ($1='admin' OR ($1='student' AND r.is_active) OR ($1='driver' AND t.driver_id=$2))`,[req.user.role,req.user.id,query.routeId??null],query,response);
      return rows.map(({driver_id,...trip})=>req.user.role==='student'?trip:{...trip,driver_id});
    }
    const trips=await this.getActiveTripSnapshot();
    return trips.filter(trip=>(!query.routeId||trip.route_id===query.routeId)&&(
      req.user.role==='admin'||(req.user.role==='student'&&trip.route_is_active)||
      (req.user.role==='driver'&&trip.driver_id===req.user.id)))
      .map(({route_is_active,driver_id,...trip})=>req.user.role==='student'?trip:{...trip,driver_id});
  }

  private async getActiveTripSnapshot() {
    const now = Date.now();
    if (this.cachedActiveTrips && now - this.cachedActiveTrips.timestamp < this.CACHE_TTL_MS) {
      return this.cachedActiveTrips.data;
    }

    if (this.activeTripsPending) return this.activeTripsPending;
    const version = this.cacheVersion;
    const pending = this.database
      .query(
        `SELECT trips.id, trips.driver_id, trips.route_id, trips.direction, trips.status, trips.started_at,
                trips.capacity, trips.passenger_count, trips.occupancy_version,
                routes.name AS route_name, routes.is_active AS route_is_active, buses.display_name, buses.registration_number,
                latest.latitude, latest.longitude, latest.accuracy_meters, latest.recorded_at
         FROM trips
         JOIN routes ON routes.id = trips.route_id
         JOIN buses ON buses.id = trips.bus_id
         LEFT JOIN trip_latest_locations latest ON latest.trip_id=trips.id
         WHERE trips.status = 'active'
         ORDER BY trips.started_at DESC LIMIT 1001`,
      )
      .then((result) => {
        if(result.rows.length>1000)throw new HttpException('Active fleet exceeds legacy snapshot limit; request a paginated snapshot',413);
        return result.rows;
      });

    this.activeTripsPending = pending;
    try {
      const rows = await pending;
      if (version === this.cacheVersion) this.cachedActiveTrips = { data: rows, timestamp: Date.now() };
      return rows;
    } finally {
      if (this.activeTripsPending === pending) this.activeTripsPending = null;
    }
  }

  @Roles("admin")
  @Get("drivers")
  drivers(@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT id, university_id, full_name, email, phone, status
         FROM app_users WHERE role = 'driver' `,[],query,response);
  }

  @Roles("admin")
  @Get("students")
  students(@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT id, university_id, full_name, email
         FROM app_users WHERE role = 'student' AND status = 'active'
         `,[],query,response);
  }

  @Roles('admin')
  @Get('students/:studentId/locations/history')
  studentHistory(@Param('studentId',new ParseUUIDPipe()) id:string,@Query() query:HistoryQuery){
    return readHistory(this.database,'user_locations',id,query);
  }
  @Roles('admin')
  @Get('trips/:tripId/locations/history')
  async tripHistory(@Param('tripId',new ParseUUIDPipe()) id:string,@Query() query:HistoryQuery,@Req() req:any){
    await this.access.requireTrip(req.user,id);
    return readHistory(this.database,'trip_locations',id,query);
  }

  @Roles("admin", "student")
  @Get("students/:studentId/location")
  studentLocation(@Param("studentId", new ParseUUIDPipe()) studentId: string, @Req() req: any) {
    if (req.user?.role === "student" && req.user.id !== studentId) {
      throw new ForbiddenException("You can only access your own location data");
    }
    return this.database
      .query(
        `SELECT id, user_id, latitude, longitude, accuracy_meters, recorded_at
         FROM user_latest_locations WHERE user_id = $1`,
        [studentId],
      )
      .then((result) => result.rows[0] ?? null);
  }

  @Roles("student", "admin")
  @Post("students/location")
  recordStudentLocation(@Body() location: StudentLocationDto, @Req() req: any) {
    if (req.user?.role === "student" && req.user.id !== location.studentId) {
      throw new ForbiddenException("You cannot post location on behalf of another user");
    }
    return this.database
      .query(
        `INSERT INTO user_locations (user_id, latitude, longitude, accuracy_meters)
         SELECT id, $2, $3, $4 FROM app_users
         WHERE id = $1 AND role = 'student' AND status = 'active'
         RETURNING id, user_id, latitude, longitude, accuracy_meters, recorded_at`,
        [
          location.studentId,
          location.latitude,
          location.longitude,
          location.accuracyMeters ?? null,
        ],
      )
      .then((result) => result.rows[0] ?? null);
  }

  @Public()
  @Get("buses")
  buses(@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT id, registration_number, display_name, capacity, is_active
         FROM buses `,[],query,response);
  }

  @Roles("admin")
  @Post("buses")
  createBus(@Body() bus: BusDto) {
    return this.database
      .query(
        `INSERT INTO buses (registration_number, display_name, capacity)
         VALUES ($1, $2, $3)
         RETURNING id, registration_number, display_name, capacity, is_active`,
        [bus.registrationNumber, bus.displayName ?? null, bus.capacity],
      )
      .then((result) => result.rows[0]);
  }

  @Roles("admin")
  @Get("reports/summary")
  reportSummary(@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT r.id,r.name AS route_name,COALESCE(s.trip_count,0)::text AS trip_count
      FROM routes r LEFT JOIN route_trip_totals s ON s.route_id=r.id`,[],query,response);
  }

  @Roles("admin")
  @Post("drivers")
  async createDriver(@Body() driver: DriverDto) {
    const passwordHash = await hash(driver.password, 12);
    return this.database
      .query(
        `INSERT INTO app_users (role, university_id, email, password_hash, full_name, phone, status)
         VALUES ('driver', $1, $2, $3, $4, $5, 'active')
         RETURNING id, university_id, email, full_name, phone, status`,
        [
          driver.universityId,
          driver.email,
          passwordHash,
          driver.fullName,
          driver.phone ?? null,
        ],
      )
      .then((result) => result.rows[0]);
  }

  @Roles('driver','admin')
  @Get('assignments')
  async assignments(@Req() req:any,@Query() query:ListQuery={},@Res({passthrough:true}) response?:Response) {
    return listPage((sql,values)=>this.database.query(sql,values),`SELECT a.id,a.driver_id,a.bus_id,a.route_id,a.direction,a.is_active,a.created_at,r.name AS route_name,b.registration_number,b.capacity
      FROM driver_assignments a JOIN routes r ON r.id=a.route_id JOIN buses b ON b.id=a.bus_id
      WHERE ($1='admin' OR a.driver_id=$2) AND a.is_active`,[req.user.role,req.user.id],query,response);
  }

  @Roles('admin')
  @Post('assignments')
  async assign(@Body() body:AssignmentDto) {
    return (await this.database.query(`INSERT INTO driver_assignments(driver_id,bus_id,route_id,direction)
      VALUES($1,$2,$3,$4) RETURNING *`,[body.driverId,body.busId,body.routeId,body.direction])).rows[0];
  }
  @Roles('admin')
  @Delete('assignments/:id')
  async unassign(@Param('id',new ParseUUIDPipe()) id:string) {
    try {
      return (await this.database.query('UPDATE driver_assignments SET is_active=false WHERE id=$1 RETURNING id',[id])).rows[0]??null;
    } catch(error) {
      if((error as {code?:string}).code==='23505')throw new ConflictException('Complete or cancel the active trip before deactivating its assignment');
      throw error;
    }
  }
  @Roles('driver')
  @Get('trips/current')
  async currentTrip(@Req() req:any) {
    // Never recover from a process-local active-trip cache.
    return {trip:(await this.database.query(`SELECT t.id,t.driver_id,t.route_id,t.bus_id,t.direction,t.status,t.started_at,t.ended_at,t.assignment_id,t.capacity,t.passenger_count,t.occupancy_version,r.name AS route_name FROM trips t JOIN routes r ON r.id=t.route_id
      WHERE t.driver_id=$1 AND t.status='active'`,[req.user.id])).rows[0]??null};
  }

  @Roles("driver", "admin")
  @Post("trips")
  startTrip(@Body() trip: TripDto, @Req() req: any) {
    if (req.user?.role === "driver" && req.user.id !== trip.driverId) {
      throw new ForbiddenException("Drivers can only start their own assigned trips");
    }
    return this.database
      .query<{ id: string; route_id: string; bus_id: string; driver_id: string; direction: string; status: string; started_at: string }>(
        `SELECT id, route_id, bus_id, driver_id, direction, status, started_at
         FROM trips
         WHERE status = 'active' AND (bus_id = $1 OR driver_id = $2)
         ORDER BY started_at DESC LIMIT 1`,
        [trip.busId, trip.driverId],
      )
      .then(async (activeResult) => {
        if (activeResult.rows[0]) {
          const existing = activeResult.rows[0];
          if (existing.driver_id !== trip.driverId || existing.bus_id !== trip.busId || existing.route_id !== trip.routeId || existing.direction !== trip.direction) {
            throw new ConflictException('Driver or bus already has an active trip');
          }
          return existing;
        }

        const newTrip = await this.database
          .query<{ id: string; route_id: string; bus_id: string; driver_id: string; direction: string; status: "active"; started_at: string }>(
            `INSERT INTO trips (route_id, bus_id, driver_id, direction, status, started_at)
             SELECT $1, $2, $3, $4, 'active', now()
             WHERE EXISTS (SELECT 1 FROM app_users WHERE id = $3 AND role = 'driver' AND status = 'active')
               AND EXISTS (SELECT 1 FROM routes WHERE id = $1 AND is_active)
               AND EXISTS (SELECT 1 FROM buses WHERE id = $2 AND is_active)
             RETURNING id, route_id, bus_id, driver_id, direction, status, started_at`,
            [trip.routeId, trip.busId, trip.driverId, trip.direction],
          )
          .then((result) => result.rows[0]);

        if (!newTrip) throw new ConflictException("Driver, bus or route is unavailable");
        this.invalidateTrips();
        await this.shuttleGateway.broadcastTripStatus({
          tripId: newTrip.id,
          routeId: newTrip.route_id,
          status: "active",
        });

        return newTrip;
      }).catch((error: { code?: string }) => {
        if (error.code === '42501') throw new ForbiddenException('No authorized assignment for this driver, bus, route and direction');
        if (error.code === '23505') throw new ConflictException('Driver or bus already has an active trip');
        throw error;
      });
  }

  @Roles("driver", "admin")
  @Put("trips/:tripId/end")
  async endTrip(@Param("tripId", new ParseUUIDPipe()) tripId: string, @Req() req: any) {
    const updated = await this.database
      .query<{ id: string; route_id: string; status: "completed"; started_at: string; ended_at: string }>(
        `UPDATE trips SET status = 'completed', ended_at = now()
         WHERE id = $1 AND status = 'active' AND ($2::text = 'admin' OR driver_id = $3::uuid)
         RETURNING id, route_id, status, started_at, ended_at`,
        [tripId, req.user.role, req.user.id],
      )
      .then((result) => result.rows[0] ?? null);

    if (!updated) throw new ForbiddenException("Active trip is not owned by this driver");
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

  @Roles("driver", "admin")
  @Put("trips/:tripId/cancel")
  async cancelTrip(@Param("tripId", new ParseUUIDPipe()) tripId: string, @Req() req: any) {
    const updated = await this.database
      .query<{ id: string; route_id: string; status: "cancelled"; started_at: string; ended_at: string }>(
        `UPDATE trips SET status = 'cancelled', ended_at = now()
         WHERE id = $1 AND status = 'active' AND ($2::text = 'admin' OR driver_id = $3::uuid)
         RETURNING id, route_id, status, started_at, ended_at`,
        [tripId, req.user.role, req.user.id],
      )
      .then((result) => result.rows[0] ?? null);

    if (!updated) throw new ForbiddenException("Active trip is not owned by this driver");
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

  @Roles("driver", "admin")
  @Post("trips/:tripId/location")
  async recordLocation(
    @Param("tripId", new ParseUUIDPipe()) tripId: string,
    @Body() location: LocationDto,
    @Req() req: any,
  ) {
    const recorded = await this.database
      .query<{ id: string; trip_id: string; latitude: string; longitude: string; accuracy_meters: string | null; recorded_at: string }>(
        `WITH authorized_trip AS MATERIALIZED (
           SELECT id FROM trips
           WHERE id = $1 AND status = 'active' AND ($5::text = 'admin' OR driver_id = $6::uuid)
           FOR SHARE
         )
         INSERT INTO trip_locations (trip_id, latitude, longitude, accuracy_meters)
         SELECT id, $2, $3, $4 FROM authorized_trip
         RETURNING id, trip_id, latitude, longitude, accuracy_meters, recorded_at`,
        [
          tripId,
          location.latitude,
          location.longitude,
          location.accuracyMeters ?? null,
          req.user.role, req.user.id,
        ],
      )
      .then((result) => result.rows[0]);

    if (!recorded) throw new ForbiddenException("Active trip is not owned by this driver");

    // Find trip route_id for targeted room broadcast
    const trip = await this.database
      .query<{ route_id: string }>(`SELECT route_id FROM trips WHERE id = $1 LIMIT 1`, [tripId])
      .then((res) => res.rows[0]);

    // Keep snapshot caching bounded by TTL; GPS updates are streamed.

    // Instant WebSocket broadcast (Zero latency)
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

  @Roles('student','driver','admin')
  @Get("trips/:tripId/location")
  async latestLocation(@Param("tripId", new ParseUUIDPipe()) tripId: string,@Req() req:any) {
    await this.access.requireTrip(req.user,tripId);
    return this.database
      .query(
        `SELECT id, trip_id, latitude, longitude, accuracy_meters, recorded_at
         FROM trip_latest_locations WHERE trip_id = $1`,
        [tripId],
      )
      .then((result) => result.rows[0] ?? null);
  }
}
