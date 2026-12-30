import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import * as aiServices from './services/aiProxy';

const ALLOWED_AI_METHODS = new Map<string, (...args: any[]) => Promise<any>>(
  Object.entries(aiServices).filter(
    (entry): entry is [string, (...args: any[]) => Promise<any>] => typeof entry[1] === 'function'
  )
);

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const checkRateLimit = (ip: string): boolean => {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    if (rateBuckets.size > 500) {
      for (const [key, value] of rateBuckets.entries()) {
        if (now > value.resetAt) rateBuckets.delete(key);
      }
    }
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  bucket.count += 1;
  return true;
};

const toSafeErrorMessage = (error: unknown): string => {
  const msg = error instanceof Error ? error.message : '';
  if (
    msg.includes('GEMINI_API_KEY is not configured') ||
    msg.includes('JSON معتبر نبود') ||
    msg.includes('not valid JSON')
  ) {
    return msg;
  }
  return 'AI service request failed. Please try again.';
};

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Increase payload limit for large files/graphs sent to AI routes
  app.use(express.json({ limit: '50mb' }));

  app.post('/api/ai/:methodName', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }

    const methodName = String(req.params.methodName || '');
    const handler = ALLOWED_AI_METHODS.get(methodName);
    if (!handler) {
      res.status(404).json({ error: 'Unknown AI endpoint.' });
      return;
    }

    if (req.body && req.body.args !== undefined && !Array.isArray(req.body.args)) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }

    const args = Array.isArray(req.body?.args) ? req.body.args : [];
    if (args.length > 12) {
      res.status(400).json({ error: 'Too many arguments in request.' });
      return;
    }

    try {
      const result = await handler(...args);
      res.json({ result });
    } catch (error: unknown) {
      res.status(500).json({ error: toSafeErrorMessage(error) });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
