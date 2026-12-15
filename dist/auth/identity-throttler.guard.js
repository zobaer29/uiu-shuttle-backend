"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityThrottlerGuard = void 0;
const common_1 = require("@nestjs/common");
const throttler_1 = require("@nestjs/throttler");
const node_crypto_1 = require("node:crypto");
let IdentityThrottlerGuard = class IdentityThrottlerGuard extends throttler_1.ThrottlerGuard {
    async getTracker(req) {
        if (req.user?.id)
            return `user:${req.user.id}`;
        if (req.method === 'POST' && req.route?.path === '/auth/login' && typeof req.body?.username === 'string') {
            const sprayKey = (0, node_crypto_1.createHash)('sha256').update(`login-source:${req.ip}`).digest('hex');
            const spray = await this.storageService.increment(sprayKey, 60000, 3000, 60000, 'login-source');
            if (spray.isBlocked) {
                const { ThrottlerException } = await Promise.resolve().then(() => require('@nestjs/throttler'));
                throw new ThrottlerException();
            }
            return `login:${(0, node_crypto_1.createHash)('sha256').update(req.body.username.trim().toLowerCase()).digest('hex')}`;
        }
        return `ip:${req.ip}`;
    }
};
exports.IdentityThrottlerGuard = IdentityThrottlerGuard;
exports.IdentityThrottlerGuard = IdentityThrottlerGuard = __decorate([
    (0, common_1.Injectable)()
], IdentityThrottlerGuard);
//# sourceMappingURL=identity-throttler.guard.js.map