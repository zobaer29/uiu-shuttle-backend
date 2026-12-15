import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../database.service';
import { Strategy } from 'passport-jwt';
export interface JwtPayload {
    sub: string;
    sid?: string;
    exp: number;
    iat: number;
    role: 'student' | 'driver' | 'admin';
    email: string | null;
    universityId: string | null;
    fullName: string;
}
declare const JwtStrategy_base: new (...args: [opt: import("passport-jwt").StrategyOptionsWithRequest] | [opt: import("passport-jwt").StrategyOptionsWithoutRequest]) => Strategy & {
    validate(...args: any[]): unknown;
};
export declare class JwtStrategy extends JwtStrategy_base {
    private readonly database;
    private readonly jwt;
    constructor(config: ConfigService, database: DatabaseService, jwt: JwtService);
    authenticateToken(token: string): Promise<{
        id: string;
        sessionId: string | null;
        tokenHash: string;
        exp: number;
        claims: JwtPayload;
        role: "student" | "driver" | "admin";
        email: string | null;
        universityId: string | null;
        fullName: string;
    }>;
    validate(request: Request, payload: JwtPayload): Promise<{
        id: string;
        sessionId: string | null;
        tokenHash: string;
        exp: number;
        claims: JwtPayload;
        role: "student" | "driver" | "admin";
        email: string | null;
        universityId: string | null;
        fullName: string;
    }>;
    validateIdentity(payload: JwtPayload, tokenHash: string): Promise<{
        id: string;
        sessionId: string | null;
        tokenHash: string;
        exp: number;
        claims: JwtPayload;
        role: "student" | "driver" | "admin";
        email: string | null;
        universityId: string | null;
        fullName: string;
    }>;
    authorizedRecipients(entries: {
        key: string;
        claims: JwtPayload;
        tokenHash: string;
    }[], routeId?: string): Promise<Set<string>>;
}
export {};
