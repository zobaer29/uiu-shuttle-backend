import {
  Body,
  ConflictException,
  Controller,
  HttpException,
  HttpStatus,
  Post,
  Req,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Throttle } from "@nestjs/throttler";
import {
  IsByteLength,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { compare, hash } from "bcryptjs";
import { DatabaseService } from "./database.service";
import { SessionService } from './auth/session.service';
import { Public } from "./auth/roles.decorator";

const UIU_EMAIL_PATTERN = /@(?:[a-z0-9-]+\.)*uiu\.ac\.bd$/i;

class LoginDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  username!: string;

  @IsString()
  @MinLength(1)
  @IsByteLength(1, 72)
  password!: string;
}

export class RegisterStudentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  fullName!: string;

  @IsEmail()
  @MaxLength(255)
  @Matches(UIU_EMAIL_PATTERN, {
    message: "Only UIU email addresses ending with uiu.ac.bd are allowed",
  })
  email!: string;

  @IsOptional()
  @IsString()
  @MinLength(4)
  @MaxLength(50)
  universityId?: string;

  @IsString()
  @MinLength(8)
  @IsByteLength(8, 72)
  password!: string;
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwtService: JwtService,
    private readonly sessions: SessionService,
  ) {}

  private async issueSessionResponse(user: {
    id: string;
    role: "student" | "driver" | "admin";
    full_name: string;
    email: string | null;
    university_id: string | null;
  }) {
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

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post("login")
  async login(@Body() credentials: LoginDto) {
    const result = await this.database.query<{
      id: string;
      role: "student" | "driver" | "admin";
      full_name: string;
      email: string | null;
      university_id: string | null;
      password_hash: string | null;
    }>(
      `SELECT id, role, full_name, email, university_id, password_hash
       FROM app_users
       WHERE (university_id = $1 OR LOWER(email) = LOWER($1))
         AND status = 'active'
       LIMIT 1`,
      [credentials.username.trim()],
    );

    const user = result.rows[0];
    if (!user?.password_hash || !(await compare(credentials.password, user.password_hash))) {
      throw new HttpException("Invalid username or password", HttpStatus.UNAUTHORIZED);
    }

    return this.issueSessionResponse(user);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post("register")
  async register(@Body() body: RegisterStudentDto) {
    const normalizedEmail = body.email.trim().toLowerCase();
    if (!UIU_EMAIL_PATTERN.test(normalizedEmail)) {
      throw new HttpException(
        "Only UIU email addresses ending with uiu.ac.bd are allowed",
        HttpStatus.BAD_REQUEST,
      );
    }
    const universityId = body.universityId?.trim() || null;
    const passwordHash = await hash(body.password, 12);

    try {
      const inserted = await this.database.query<{
        id: string;
        role: "student";
        full_name: string;
        email: string | null;
        university_id: string | null;
      }>(
        `INSERT INTO app_users (role, full_name, email, university_id, password_hash, status)
         VALUES ('student', $1, $2, $3, $4, 'active')
         RETURNING id, role, full_name, email, university_id`,
        [body.fullName.trim(), normalizedEmail, universityId, passwordHash],
      );
      return this.issueSessionResponse(inserted.rows[0]);
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictException("An account with this UIU email or student ID already exists");
      }
      throw error;
    }
  }

  @Post('logout')
  async logout(@Req() req: any) {
    await this.sessions.revoke(req.user);
    return {success:true};
  }

}
