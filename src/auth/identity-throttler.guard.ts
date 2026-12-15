import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
@Injectable()
export class IdentityThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req:Record<string,any>) {
    if(req.user?.id) return `user:${req.user.id}`;
    if(req.method==='POST' && req.route?.path==='/auth/login' && typeof req.body?.username==='string') {
      // Per-account budgets avoid locking unrelated campus users out behind one NAT.
      // A separate shared high ceiling limits account spraying from one source IP.
      const sprayKey=createHash('sha256').update(`login-source:${req.ip}`).digest('hex');
      const spray=await this.storageService.increment(sprayKey,60000,3000,60000,'login-source');
      if(spray.isBlocked) { const {ThrottlerException}=await import('@nestjs/throttler');throw new ThrottlerException(); }
      return `login:${createHash('sha256').update(req.body.username.trim().toLowerCase()).digest('hex')}`;
    }
    return `ip:${req.ip}`;
  }
}
