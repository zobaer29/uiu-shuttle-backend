import { ConfigService } from '@nestjs/config';
export declare function jwtSecret(config: ConfigService): string;
export declare function allowedOrigin(origin: string | undefined): boolean;
export declare function trustedProxies(): false | string[];
