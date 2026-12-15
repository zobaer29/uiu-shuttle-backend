"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.jwtSecret = jwtSecret;
exports.allowedOrigin = allowedOrigin;
exports.trustedProxies = trustedProxies;
const node_net_1 = require("node:net");
function jwtSecret(config) {
    const secret = config.get('JWT_SECRET');
    const counts = new Map();
    for (const char of secret ?? '')
        counts.set(char, (counts.get(char) ?? 0) + 1);
    let entropy = 0;
    for (const count of counts.values()) {
        const probability = count / secret.length;
        entropy -= probability * Math.log2(probability);
    }
    if (!secret || Buffer.byteLength(secret) < 32 || secret.trim() !== secret ||
        /[\s\x00-\x1f\x7f]/u.test(secret) ||
        /secret|password|example|placeholder|replace[-_]?with|change[-_]?me|development|test[-_]?only/i.test(secret) ||
        entropy * secret.length < 128 || /^(.{1,32})\1+$/u.test(secret)) {
        throw new Error('JWT_SECRET must be a randomly generated secret of at least 32 bytes; weak and placeholder values are not allowed');
    }
    return secret;
}
function allowedOrigin(origin) {
    if (!origin)
        return true;
    const configured = process.env.ALLOWED_ORIGINS?.split(',').map(value => value.trim()).filter(Boolean);
    const origins = configured?.length ? configured : (process.env.NODE_ENV === 'production' ? ['https://uiu-shuttle-admin.vercel.app'] : [
        'http://localhost:3000', 'http://127.0.0.1:3000',
        'http://localhost:8081', 'http://127.0.0.1:8081', 'http://localhost:19006',
    ]);
    return origins.includes(origin);
}
function trustedProxies() {
    const configured = process.env.TRUSTED_PROXIES;
    if (!configured?.trim())
        return false;
    const ranges = configured.split(',').map(value => value.trim());
    for (const range of ranges) {
        const [address, prefix, ...extra] = range.split('/');
        const version = (0, node_net_1.isIP)(address);
        if (!version || extra.length || (prefix !== undefined && (!/^\d+$/.test(prefix) || Number(prefix) < (version === 4 ? 24 : 64) || Number(prefix) > (version === 4 ? 32 : 128)))) {
            throw new Error('TRUSTED_PROXIES must contain explicit proxy IP addresses or narrow CIDR ranges');
        }
    }
    return ranges;
}
//# sourceMappingURL=security-config.js.map