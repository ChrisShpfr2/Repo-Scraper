import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { ALL_PRESETS, crawlerEngine } from './server/crawler-engine.ts';
import {
  ALL_KNOWN_LICENSES,
  COPYLEFT_LICENSES,
  isLicenseAllowed,
  MARKETPLACE_SAFE_LICENSES,
} from './server/licenses-and-dedup.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function bootstrap(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Crawler status + presets
  app.get('/api/crawler/status', (_req, res) => {
    res.json({
      snapshot: crawlerEngine.getSnapshot(),
      presets: ALL_PRESETS,
      connections: crawlerEngine.getConnections(),
      licensePresets: {
        marketplaceSafe: MARKETPLACE_SAFE_LICENSES,
        copyleft: COPYLEFT_LICENSES,
        allKnown: ALL_KNOWN_LICENSES,
      },
    });
  });

  // Real-time SSE stream for crawler state & live logs
  app.get('/api/crawler/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = () => {
      const payload = JSON.stringify({
        snapshot: crawlerEngine.getSnapshot(),
        connections: crawlerEngine.getConnections(),
      });
      res.write(`data: ${payload}\n\n`);
    };

    sendEvent();
    const unsubscribe = crawlerEngine.subscribe(() => {
      sendEvent();
    });

    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/crawler/start', (_req, res) => {
    crawlerEngine.start();
    res.json({ snapshot: crawlerEngine.getSnapshot() });
  });

  app.post('/api/crawler/pause', (_req, res) => {
    crawlerEngine.pause();
    res.json({ snapshot: crawlerEngine.getSnapshot() });
  });

  app.post('/api/crawler/reset', (_req, res) => {
    crawlerEngine.resetCheckpoint();
    res.json({ snapshot: crawlerEngine.getSnapshot() });
  });

  app.put('/api/crawler/config', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const validSorts = ['stars', 'forks', 'updated', 'trending'];
      const validLicenseModes = ['marketplace_safe', 'permissive_and_copyleft', 'custom', 'all'];
      const updated = crawlerEngine.updateConfig({
        scrapeAllCategories:
          typeof body.scrapeAllCategories === 'boolean' ? body.scrapeAllCategories : undefined,
        enabledSources: Array.isArray(body.enabledSources)
          ? body.enabledSources.filter(
              (v): v is 'github' | 'huggingface' => v === 'github' || v === 'huggingface',
            )
          : undefined,
        selectedPresetIds: Array.isArray(body.selectedPresetIds)
          ? body.selectedPresetIds.filter((v): v is string => typeof v === 'string')
          : undefined,
        customQuery: typeof body.customQuery === 'string' ? body.customQuery : undefined,
        crawlSortBy:
          typeof body.crawlSortBy === 'string' && validSorts.includes(body.crawlSortBy)
            ? (body.crawlSortBy as 'stars' | 'forks' | 'updated' | 'trending')
            : undefined,
        minStars: typeof body.minStars === 'number' ? body.minStars : undefined,
        licenseMode:
          typeof body.licenseMode === 'string' && validLicenseModes.includes(body.licenseMode)
            ? (body.licenseMode as 'marketplace_safe' | 'permissive_and_copyleft' | 'custom' | 'all')
            : undefined,
        allowedLicenses: Array.isArray(body.allowedLicenses)
          ? body.allowedLicenses.filter((v): v is string => typeof v === 'string')
          : undefined,
        allowUnspecifiedLicense:
          typeof body.allowUnspecifiedLicense === 'boolean'
            ? body.allowUnspecifiedLicense
            : undefined,
        requireScreenshots:
          typeof body.requireScreenshots === 'boolean' ? body.requireScreenshots : undefined,
        requireLogo: typeof body.requireLogo === 'boolean' ? body.requireLogo : undefined,
        requireDescription:
          typeof body.requireDescription === 'boolean' ? body.requireDescription : undefined,
        maxItemsPerRun:
          body.maxItemsPerRun === null || body.maxItemsPerRun === '' || body.maxItemsPerRun === 0
            ? 0
            : typeof body.maxItemsPerRun === 'number'
              ? body.maxItemsPerRun
              : undefined,
        autoFailover: typeof body.autoFailover === 'boolean' ? body.autoFailover : undefined,
        autoResumeOnReset:
          typeof body.autoResumeOnReset === 'boolean' ? body.autoResumeOnReset : undefined,
        rotateSourcesEachBatch:
          typeof body.rotateSourcesEachBatch === 'boolean' ? body.rotateSourcesEachBatch : undefined,
        webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl : undefined,
        delayMs: typeof body.delayMs === 'number' ? body.delayMs : undefined,
      });
      res.json({ config: updated, snapshot: crawlerEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid crawler configuration',
      });
    }
  });

  app.post('/api/crawler/scrape-repo', async (req, res) => {
    try {
      const repo = typeof req.body?.repo === 'string' ? req.body.repo : '';
      const result = await crawlerEngine.scrapeSingleRepo(repo);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to scrape repository',
      });
    }
  });

  // Marketplace Catalog endpoints
  app.get('/api/catalog', (req, res) => {
    let items = crawlerEngine.getCatalog();
    const source = typeof req.query.source === 'string' ? req.query.source : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'json';

    if (source === 'github' || source === 'huggingface') {
      items = items.filter((item) => item.source === source);
    }
    if (category && category !== 'All') {
      items = items.filter((item) => item.category === category);
    }
    if (q) {
      items = items.filter(
        (item) =>
          item.fullName.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.topics.some((t) => t.toLowerCase().includes(q)) ||
          (item.language ?? '').toLowerCase().includes(q) ||
          (item.sdk ?? '').toLowerCase().includes(q),
      );
    }

    if (format === 'csv') {
      const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
      const header = [
        'source',
        'fullName',
        'name',
        'owner',
        'category',
        'stars',
        'likes',
        'forks',
        'watchers',
        'openIssues',
        'language',
        'sdk',
        'runtimeHardware',
        'license',
        'description',
        'logoUrl',
        'screenshots',
        'htmlUrl',
        'homepageUrl',
        'topics',
        'models',
        'scrapedAt',
      ].join(',');

      const rows = items.map((item) =>
        [
          escapeCsv(item.source),
          escapeCsv(item.fullName),
          escapeCsv(item.name),
          escapeCsv(item.owner),
          escapeCsv(item.category),
          String(item.stars),
          String(item.likes),
          String(item.forks),
          String(item.watchers),
          String(item.openIssues),
          escapeCsv(item.language ?? ''),
          escapeCsv(item.sdk ?? ''),
          escapeCsv(item.runtimeHardware ?? ''),
          escapeCsv(item.license ?? ''),
          escapeCsv(item.description),
          escapeCsv(item.logoUrl),
          escapeCsv(item.screenshots.join(' | ')),
          escapeCsv(item.htmlUrl),
          escapeCsv(item.homepageUrl ?? ''),
          escapeCsv(item.topics.join(', ')),
          escapeCsv(item.models.join(', ')),
          escapeCsv(item.scrapedAt),
        ].join(','),
      );

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="repoharvester-catalog.csv"');
      res.send([header, ...rows].join('\n'));
      return;
    }

    res.json({ items, total: items.length });
  });

  app.post('/api/catalog/deduplicate', (_req, res) => {
    const result = crawlerEngine.deduplicateNow();
    res.json(result);
  });

  app.delete('/api/catalog', (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id : '';
    const clearAll = req.query.clearAll === 'true';
    if (clearAll) {
      crawlerEngine.clearCatalog();
      res.json({ ok: true, cleared: true });
      return;
    }
    if (!id) {
      res.status(400).json({ error: 'Provide ?id=owner/repo or ?clearAll=true' });
      return;
    }
    const deleted = crawlerEngine.deleteCatalogItem(id.toLowerCase());
    res.json({ ok: deleted });
  });

  // Marketplace Sync API v1 (for external marketplace websites to auto-sync catalog)
  const checkMarketplaceAuth: express.RequestHandler = (req, res, next) => {
    const configuredKey = (process.env.MARKETPLACE_API_KEY ?? '').trim();
    if (!configuredKey) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      next();
      return;
    }
    const authHeader = req.headers.authorization ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const a = Buffer.from(token);
    const b = Buffer.from(configuredKey);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Unauthorized: invalid Marketplace API key' });
      return;
    }
    next();
  };

  app.get('/api/v1/marketplace/catalog', checkMarketplaceAuth, (req, res) => {
    let items = crawlerEngine.getCatalog();
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const source = typeof req.query.source === 'string' ? req.query.source : '';
    const licenseParam = typeof req.query.license === 'string' ? req.query.license : '';
    const licenseMode =
      typeof req.query.licenseMode === 'string' ? req.query.licenseMode : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const updatedAfter =
      typeof req.query.updatedAfter === 'string' ? Date.parse(req.query.updatedAfter) : NaN;
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
    const limit = Math.min(250, Math.max(1, Number(req.query.limit) || 50));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    if (source === 'github' || source === 'huggingface') {
      items = items.filter(
        (i) => i.source === source || i.sources.some((s) => s.platform === source),
      );
    }
    if (category && category !== 'All') {
      items = items.filter((i) => i.category === category);
    }
    if (licenseParam) {
      items = items.filter((i) => (i.license ?? '').toLowerCase() === licenseParam.toLowerCase());
    } else if (licenseMode === 'marketplace_safe') {
      items = items.filter((i) =>
        isLicenseAllowed(i.license, {
          licenseMode: 'marketplace_safe',
          allowedLicenses: [...MARKETPLACE_SAFE_LICENSES],
          allowUnspecifiedLicense: false,
        }),
      );
    }
    if (Number.isFinite(updatedAfter)) {
      items = items.filter((i) => new Date(i.scrapedAt).getTime() > updatedAfter);
    }
    if (q) {
      items = items.filter(
        (i) =>
          i.fullName.toLowerCase().includes(q) ||
          i.name.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q) ||
          i.topics.some((t) => t.toLowerCase().includes(q)),
      );
    }

    items = [...items].sort((a, b) => {
      if (sort === 'stars') return b.stars - a.stars;
      if (sort === 'forks') return b.forks - a.forks;
      if (sort === 'updated') return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      return new Date(b.scrapedAt).getTime() - new Date(a.scrapedAt).getTime();
    });

    const total = items.length;
    const paged = items.slice(offset, offset + limit);

    res.json({
      version: '1.0',
      generatedAt: new Date().toISOString(),
      total,
      limit,
      offset,
      hasMore: offset + paged.length < total,
      nextOffset: offset + paged.length < total ? offset + paged.length : null,
      items: paged,
    });
  });

  app.get('/api/v1/marketplace/changes', checkMarketplaceAuth, (req, res) => {
    const sinceParam = typeof req.query.since === 'string' ? req.query.since : '';
    const sinceMs = sinceParam ? Date.parse(sinceParam) : 0;
    const allItems = crawlerEngine.getCatalog();
    const changed = Number.isFinite(sinceMs) && sinceMs > 0
      ? allItems.filter((i) => new Date(i.scrapedAt).getTime() > sinceMs)
      : allItems;

    res.json({
      syncCursor: new Date().toISOString(),
      count: changed.length,
      totalCatalog: allItems.length,
      items: changed,
    });
  });

  app.get('/api/v1/marketplace/items', checkMarketplaceAuth, (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.toLowerCase() : '';
    if (!id) {
      res.status(400).json({ error: 'Provide ?id=gh:owner/repo or ?id=hf:owner/space' });
      return;
    }
    const found = crawlerEngine
      .getCatalog()
      .find((i) => i.id === id || i.mergedAliases.includes(id));
    if (!found) {
      res.status(404).json({ error: 'Item not found' });
      return;
    }
    res.json({ item: found });
  });

  app.get('/api/v1/marketplace/categories', checkMarketplaceAuth, (_req, res) => {
    const items = crawlerEngine.getCatalog();
    const categories: Record<string, number> = {};
    const licenses: Record<string, number> = {};
    const sources: Record<string, number> = { github: 0, huggingface: 0, mergedMultiSource: 0 };

    for (const item of items) {
      categories[item.category] = (categories[item.category] ?? 0) + 1;
      const lic = item.license ?? 'Unspecified';
      licenses[lic] = (licenses[lic] ?? 0) + 1;
      if (item.sources.some((s) => s.platform === 'github')) sources.github += 1;
      if (item.sources.some((s) => s.platform === 'huggingface')) sources.huggingface += 1;
      if (item.sources.length > 1) sources.mergedMultiSource += 1;
    }

    res.json({
      total: items.length,
      sources,
      categories,
      licenses,
    });
  });

  // Connection Pool & Failover endpoints
  app.get('/api/connections', (_req, res) => {
    res.json({ connections: crawlerEngine.getConnections() });
  });

  app.post('/api/connections', async (req, res) => {
    try {
      const label = typeof req.body?.label === 'string' ? req.body.label : '';
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const source = req.body?.source === 'huggingface' ? 'huggingface' : 'github';
      const slot = await crawlerEngine.addPatConnection(label, token, source);
      res.status(201).json({ connection: slot, connections: crawlerEngine.getConnections() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to add connection',
      });
    }
  });

  app.post('/api/connections/:id/probe', async (req, res) => {
    try {
      const slot = await crawlerEngine.probeConnection(req.params.id);
      res.json({ connection: slot, connections: crawlerEngine.getConnections() });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Connection not found',
      });
    }
  });

  app.patch('/api/connections/:id', (req, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      const slot = crawlerEngine.toggleConnection(req.params.id, enabled);
      res.json({ connection: slot, connections: crawlerEngine.getConnections() });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Connection not found',
      });
    }
  });

  app.delete('/api/connections/:id', (req, res) => {
    try {
      crawlerEngine.removeConnection(req.params.id);
      res.json({ ok: true, connections: crawlerEngine.getConnections() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Cannot delete connection',
      });
    }
  });

  // Mount Vite middleware in development or static dist in production
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RepoHarvester server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start RepoHarvester server:', err);
  process.exit(1);
});
