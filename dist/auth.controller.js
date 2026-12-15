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
exports.AuthController = exports.RegisterStudentDto = void 0;
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const throttler_1 = require("@nestjs/throttler");
const class_validator_1 = require("class-validator");
const bcryptjs_1 = require("bcryptjs");
const database_service_1 = require("./database.service");
const session_service_1 = require("./auth/session.service");
const roles_decorator_1 = require("./auth/roles.decorator");
const UIU_EMAIL_PATTERN = /@(?:[a-z0-9-]+\.)*uiu\.ac\.bd$/i;
class LoginDto {
    username;
    password;
}
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], LoginDto.prototype, "username", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(1),
    (0, class_validator_1.IsByteLength)(1, 72),
    __metadata("design:type", String)
], LoginDto.prototype, "password", void 0);
class RegisterStudentDto {
    fullName;
    email;
    universityId;
    password;
}
exports.RegisterStudentDto = RegisterStudentDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(2),
    (0, class_validator_1.MaxLength)(255),
    __metadata("design:type", String)
], RegisterStudentDto.prototype, "fullName", void 0);
__decorate([
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(255),
    (0, class_validator_1.Matches)(UIU_EMAIL_PATTERN, {
        message: "Only UIU email addresses ending with uiu.ac.bd are allowed",
    }),
    __metadata("design:type", String)
], RegisterStudentDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(4),
    (0, class_validator_1.MaxLength)(50),
    __metadata("design:type", String)
], RegisterStudentDto.prototype, "universityId", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MinLength)(8),
    (0, class_validator_1.IsByteLength)(8, 72),
    __metadata("design:type", String)
], RegisterStudentDto.prototype, "password", void 0);
let AuthController = class AuthController {
    database;
    jwtService;
    sessions;
    constructor(database, jwtService, sessions) {
        this.database = database;
        this.jwtService = jwtService;
        this.sessions = sessions;
    }
    async issueSessionResponse(user) {
        const session = await this.sessions.create(user.id);
        const payload = {
            sid: session.id,
            sub: user.id,
            role: user.role,
            fullName: user.full_name,
            email: user.email,
            universityId: user.university_id,
        };
        const accessToken = await this.jwtService.signAsync(payload, {
            expiresIn: Math.max(1, Math.floor((new Date(session.expires_at).getTime() - Date.now()) / 1000)),
        });
        return {
            access_token: accessToken,
            user: {
                id: user.id,
                role: user.role,
                fullName: user.full_name,
                email: user.email,
                universityId: user.university_id,
            },
        };
    }
    async login(credentials) {
        const result = await this.database.query(`SELECT id, role, full_name, email, university_id, password_hash
       FROM app_users
       WHERE (university_id = $1 OR LOWER(email) = LOWER($1))
         AND status = 'active'
       LIMIT 1`, [credentials.username.trim()]);
        const user = result.rows[0];
        if (!user?.password_hash || !(await (0, bcryptjs_1.compare)(credentials.password, user.password_hash))) {
            throw new common_1.HttpException("Invalid username or password", common_1.HttpStatus.UNAUTHORIZED);
        }
        return this.issueSessionResponse(user);
    }
    async register(body) {
        const normalizedEmail = body.email.trim().toLowerCase();
        if (!UIU_EMAIL_PATTERN.test(normalizedEmail)) {
            throw new common_1.HttpException("Only UIU email addresses ending with uiu.ac.bd are allowed", common_1.HttpStatus.BAD_REQUEST);
        }
        const universityId = body.universityId?.trim() || null;
        const passwordHash = await (0, bcryptjs_1.hash)(body.password, 12);
        try {
            const inserted = await this.database.query(`INSERT INTO app_users (role, full_name, email, university_id, password_hash, status)
         VALUES ('student', $1, $2, $3, $4, 'active')
         RETURNING id, role, full_name, email, university_id`, [body.fullName.trim(), normalizedEmail, universityId, passwordHash]);
            return this.issueSessionResponse(inserted.rows[0]);
        }
        catch (error) {
            if (error.code === "23505") {
                throw new common_1.ConflictException("An account with this UIU email or student ID already exists");
            }
            throw error;
        }
    }
    async logout(req) {
        await this.sessions.revoke(req.user);
        return { success: true };
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60000 } }),
    (0, common_1.Post)("login"),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [LoginDto]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
__decorate([
    (0, roles_decorator_1.Public)(),
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60000 } }),
    (0, common_1.Post)("register"),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [RegisterStudentDto]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "register", null);
__decorate([
    (0, common_1.Post)('logout'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
exports.AuthController = AuthController = __decorate([
    (0, common_1.Controller)("auth"),
    __metadata("design:paramtypes", [database_service_1.DatabaseService,
        jwt_1.JwtService,
        session_service_1.SessionService])
], AuthController);
//# sourceMappingURL=auth.controller.js.map