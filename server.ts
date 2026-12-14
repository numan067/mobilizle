import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns/promises';
import net from 'node:net';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateIp(mapped);
    }
    return false;
  }
  return true;
}

async function validateExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Geçersiz URL formatı');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Yalnızca http ve https adresleri desteklenir');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Yerel adreslere erişim engellendi');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Özel ağ adreslerine erişim engellendi');
    }
    return parsed;
  }

  const addresses = await dns.lookup(host, { all: true });
  if (!addresses.length) {
    throw new Error('Alan adı çözümlenemedi');
  }
  for (const addr of addresses) {
    if (isPrivateIp(addr.address)) {
      throw new Error('Özel ağ adreslerine erişim engellendi');
    }
  }

  return parsed;
}

function rewriteM3u8Manifest(content: string, baseUrl: string): string {
  const lines = content.split(/\r?\n/);
  const toProxy = (uri: string): string => {
    try {
      const resolved = new URL(uri, baseUrl).toString();
      return `/api/proxy?url=${encodeURIComponent(resolved)}`;
    } catch {
      return uri;
    }
  };

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${toProxy(uri)}"`);
      }
      return toProxy(trimmed);
    })
    .join('\n');
}

async function startServer() {
  const app = express();

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Fetch external M3U playlists safely (for IPTV-Org Turkey or user M3U URLs)
  app.get('/api/m3u', async (req: Request, res: Response) => {
    const target = typeof req.query.url === 'string' ? req.query.url : '';
    if (!target) {
      res.status(400).json({ error: 'url parametresi gerekli' });
      return;
    }

    try {
      const safeUrl = await validateExternalUrl(target);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);

      const upstream = await fetch(safeUrl.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MobilizleTV/1.0)',
          Accept: '*/*',
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(502).json({ error: `Oynatma listesi alınamadı (HTTP ${upstream.status})` });
        return;
      }

      const text = await upstream.text();
      if (text.length > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Oynatma listesi boyutu sınırı aşıldı' });
        return;
      }

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Liste yüklenemedi';
      res.status(400).json({ error: message });
    }
  });

  // CORS-safe HLS manifest & segment proxy
  app.get('/api/proxy', async (req: Request, res: Response) => {
    const target = typeof req.query.url === 'string' ? req.query.url : '';
    if (!target) {
      res.status(400).json({ error: 'url parametresi gerekli' });
      return;
    }

    try {
      const safeUrl = await validateExternalUrl(target);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      const upstream = await fetch(safeUrl.toString(), {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: '*/*',
          Origin: safeUrl.origin,
          Referer: `${safeUrl.origin}/`,
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Yayın kaynağı yanıt vermedi (${upstream.status})` });
        return;
      }

      const finalUrl = upstream.url || safeUrl.toString();
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const isPlaylist =
        finalUrl.toLowerCase().includes('.m3u8') ||
        contentType.toLowerCase().includes('mpegurl') ||
        contentType.toLowerCase().includes('vnd.apple.mpegurl');

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');

      if (isPlaylist) {
        const manifestText = await upstream.text();
        const rewritten = rewriteM3u8Manifest(manifestText, finalUrl);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.send(rewritten);
        return;
      }

      res.setHeader('Content-Type', contentType);
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Akış proxy hatası';
      res.status(502).json({ error: message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mobilizle TV listening on http://localhost:${PORT}`);
  });
}

startServer();
