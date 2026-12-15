import { isIP } from 'node:net';
import { ConfigService } from '@nestjs/config';

export function jwtSecret(config: ConfigService): string {
  const secret = config.get<string>('JWT_SECRET');
  // Reject common placeholders and obvious low-entropy values. Operators must
  // still generate this value using a CSPRNG (e.g. openssl rand -hex 32).
  const counts = new Map<string, number>();
  for (const char of secret ?? '') counts.set(char, (counts.get(char) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / secret!.length;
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

export function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Native clients do not send a browser Origin header.
  const configured = process.env.ALLOWED_ORIGINS?.split(',').map(value => value.trim()).filter(Boolean);
  const origins = configured?.length ? configured : (process.env.NODE_ENV === 'production' ? ['https://uiu-shuttle-admin.vercel.app'] : [
    'http://localhost:3000', 'http://127.0.0.1:3000',
    'http://localhost:8081', 'http://127.0.0.1:8081', 'http://localhost:19006',
  ]);
  return origins.includes(origin);
}

export function trustedProxies():false|string[] {
  const configured=process.env.TRUSTED_PROXIES;
  if(!configured?.trim()) return false;
  const ranges=configured.split(',').map(value=>value.trim());
  for(const range of ranges) {
    const [address,prefix,...extra]=range.split('/');const version=isIP(address);
    if(!version || extra.length || (prefix!==undefined && (!/^\d+$/.test(prefix) || Number(prefix)<(version===4?24:64) || Number(prefix)>(version===4?32:128)))) {
      throw new Error('TRUSTED_PROXIES must contain explicit proxy IP addresses or narrow CIDR ranges');
    }
  }
  return ranges;
}
