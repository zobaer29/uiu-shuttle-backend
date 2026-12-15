import { JwtService } from "@nestjs/jwt";
import { DatabaseService } from "./database.service";
import { SessionService } from './auth/session.service';
declare class LoginDto {
    username: string;
    password: string;
}
export declare class RegisterStudentDto {
    fullName: string;
    email: string;
    universityId?: string;
    password: string;
}
export declare class AuthController {
    private readonly database;
    private readonly jwtService;
    private readonly sessions;
    constructor(database: DatabaseService, jwtService: JwtService, sessions: SessionService);
    private issueSessionResponse;
    login(credentials: LoginDto): Promise<{
        access_token: string;
        user: {
            id: string;
            role: "student" | "driver" | "admin";
            fullName: string;
            email: string | null;
            universityId: string | null;
        };
    }>;
    register(body: RegisterStudentDto): Promise<{
        access_token: string;
        user: {
            id: string;
            role: "student" | "driver" | "admin";
            fullName: string;
            email: string | null;
            universityId: string | null;
        };
    }>;
    logout(req: any): Promise<{
        success: boolean;
    }>;
}
export {};
