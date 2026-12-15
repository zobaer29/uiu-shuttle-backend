import { ThrottlerGuard } from '@nestjs/throttler';
export declare class IdentityThrottlerGuard extends ThrottlerGuard {
    protected getTracker(req: Record<string, any>): Promise<string>;
}
