import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_GITHUB_REPO = 'cidlallagosta/LLAMADA-POR-VOZ-V2';
const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

// Server-side rate limiter to prevent spam against the GitHub API
const reportRateMap = new Map<string, number[]>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 6;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = (reportRateMap.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    reportRateMap.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  reportRateMap.set(ip, timestamps);
  return false;
}

function getAllowedTargetRepo(): string {
  const envRepo = (process.env.GITHUB_AUTO_FIX_REPO || '').trim();
  if (envRepo && REPO_PATTERN.test(envRepo)) {
    return envRepo;
  }
  return DEFAULT_GITHUB_REPO;
}

function sanitizeRepoParam(raw: unknown): string {
  if (typeof raw !== 'string') return getAllowedTargetRepo();
  const cleaned = raw.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  return REPO_PATTERN.test(cleaned) ? cleaned : getAllowedTargetRepo();
}

function isSafeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/github/status', (_req: Request, res: Response) => {
    const token = process.env.GITHUB_AUTO_FIX_TOKEN?.trim();
    res.json({
      configured: Boolean(token),
      repo: getAllowedTargetRepo(),
    });
  });

  app.post('/api/github/report', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (isRateLimited(clientIp)) {
      res.status(429).json({
        ok: false,
        error: 'Demasiados reportes enviados en poco tiempo. Espera unos minutos.',
      });
      return;
    }

    const token = process.env.GITHUB_AUTO_FIX_TOKEN?.trim();
    const targetRepo = getAllowedTargetRepo();

    if (!token) {
      res.status(202).json({
        ok: false,
        fallbackRequired: true,
        repo: targetRepo,
        reason: 'GITHUB_AUTO_FIX_TOKEN no está configurado en el servidor.',
      });
      return;
    }

    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const rawBody = typeof req.body?.body === 'string' ? req.body.body.trim() : '';

    if (!rawTitle || !rawBody) {
      res.status(400).json({
        ok: false,
        error: 'El título y el cuerpo del informe son obligatorios.',
      });
      return;
    }

    const title = rawTitle.slice(0, 140);
    const body = rawBody.slice(0, 12000);

    try {
      const ghRes = await fetch(`https://api.github.com/repos/${targetRepo}/issues`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Llamada-por-voz-Car-Unit',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title,
          body,
          labels: ['auto-fix'],
        }),
      });

      if (!ghRes.ok) {
        const status = ghRes.status;
        res.status(502).json({
          ok: false,
          fallbackRequired: true,
          repo: targetRepo,
          reason: `GitHub respondió con estado ${status}. Usa el enlace manual o copia el informe.`,
        });
        return;
      }

      const data = (await ghRes.json()) as { html_url?: string; number?: number };
      res.status(201).json({
        ok: true,
        repo: targetRepo,
        issueUrl: isSafeHttpsUrl(data.html_url),
        issueNumber: typeof data.number === 'number' ? data.number : null,
      });
    } catch {
      res.status(502).json({
        ok: false,
        fallbackRequired: true,
        repo: targetRepo,
        reason: 'No se pudo conectar con GitHub. Usa el enlace manual o copia el informe.',
      });
    }
  });

  app.get('/api/github/releases/latest', async (req: Request, res: Response) => {
    const repo = sanitizeRepoParam(req.query.repo);
    const token = process.env.GITHUB_AUTO_FIX_TOKEN?.trim();
    const targetRepo = getAllowedTargetRepo();
    const releaseUrl = `https://api.github.com/repos/${repo}/releases/latest`;

    const baseHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Llamada-por-voz-Car-Unit',
    };

    try {
      const useToken = Boolean(token && repo.toLowerCase() === targetRepo.toLowerCase());
      let ghRes = await fetch(releaseUrl, {
        headers: useToken ? { ...baseHeaders, Authorization: `Bearer ${token}` } : baseHeaders,
      });

      // If the configured token is expired/invalid, retry publicly so public repos still work
      if (useToken && (ghRes.status === 401 || ghRes.status === 403)) {
        ghRes = await fetch(releaseUrl, { headers: baseHeaders });
      }

      if (ghRes.status === 404) {
        res.json({
          found: false,
          repo,
          message: `Aún no hay versiones publicadas en GitHub Releases para ${repo}.`,
        });
        return;
      }

      if (!ghRes.ok) {
        res.json({
          found: false,
          repo,
          message: `No se pudo consultar GitHub Releases (HTTP ${ghRes.status}).`,
        });
        return;
      }

      const release = (await ghRes.json()) as {
        tag_name?: string;
        name?: string;
        published_at?: string;
        html_url?: string;
        body?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };

      const apkAsset = Array.isArray(release.assets)
        ? release.assets.find(
            (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.apk')
          )
        : undefined;

      res.json({
        found: true,
        repo,
        tagName: typeof release.tag_name === 'string' ? release.tag_name : '',
        name: typeof release.name === 'string' ? release.name : '',
        publishedAt: typeof release.published_at === 'string' ? release.published_at : '',
        htmlUrl: isSafeHttpsUrl(release.html_url),
        body: typeof release.body === 'string' ? release.body.slice(0, 1000) : '',
        apkUrl: isSafeHttpsUrl(apkAsset?.browser_download_url),
      });
    } catch {
      res.json({
        found: false,
        repo,
        message: 'Error de red al comprobar GitHub Releases.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Llamada por voz escuchando en http://0.0.0.0:${PORT}`);
  });
}

void startServer();
