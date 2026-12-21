import os from 'node:os';
import { isIP } from 'node:net';

const loopback = (ip) => ip === '127.0.0.1' || ip === '::1';
const address = (ip) => ip?.replace(/^::ffff:/, '') || '';
const ipv4Number = (ip) => ip.split('.').reduce((n, b) => ((n << 8) | Number(b)) >>> 0, 0);
const one = (value) => typeof value === 'string' && !value.includes(',') ? value : '';

export function requestAccess(req, env = process.env, interfaces = os.networkInterfaces()) {
  const ip = address(req.socket.remoteAddress);
  const host = one(req.headers.host)?.toLowerCase().replace(/:\d+$/, '') || '';
  const tunnelHost = (env.COMANDA_TUNNEL_HOST || '').toLowerCase();
  const tunnelIp = one(req.headers['cf-connecting-ip']);
  const forwardedProto = one(req.headers['x-forwarded-proto']);
  const proxyHeaders = req.headers.forwarded || req.headers['x-forwarded-for'] ||
    req.headers['cf-connecting-ip'] || req.headers['x-forwarded-proto'];
  if (tunnelHost && host === tunnelHost) {
    const allowed = loopback(ip) && !req.socket.encrypted &&
      forwardedProto === 'https' && isIP(tunnelIp) !== 0 &&
      !req.headers.forwarded;
    return { allowed, secure: allowed, local: false, ip: allowed ? tunnelIp : ip,
      origin: 'https://' + tunnelHost };
  }
  const nets = Object.values(interfaces).flat().filter((n) => n.family === 'IPv4' &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address));
  const names = ['localhost', '127.0.0.1', '[::1]', os.hostname().toLowerCase(),
    os.hostname().toLowerCase() + '.local', ...nets.map((n) => n.address),
    ...(env.COMANDA_LOCAL_HOSTS || '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean)];
  const connected = isIP(ip) === 4 && nets.some((n) =>
    (ipv4Number(ip) & ipv4Number(n.netmask)) === (ipv4Number(n.address) & ipv4Number(n.netmask)));
  const publicAccess = env.COMANDA_PUBLIC_HOST && host === env.COMANDA_PUBLIC_HOST.toLowerCase() &&
    req.socket.encrypted;
  const allowed = Boolean((publicAccess || (names.includes(host) && (loopback(ip) || connected))) && !proxyHeaders);
  return { allowed, secure: Boolean(req.socket.encrypted), local: loopback(ip), ip,
    origin: (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host };
}
