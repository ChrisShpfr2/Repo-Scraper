import fs from 'fs';
import path from 'path';
import type { CatalogItem, ConnectionSlot, CrawlCheckpoint, CrawlConfig } from '../src/types/crawler.ts';
import { MARKETPLACE_SAFE_LICENSES, normalizeLicenseId } from './licenses-and-dedup.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CATALOG_PATH = path.resolve(DATA_DIR, 'catalog.json');
const STATE_PATH = path.resolve(DATA_DIR, 'crawler-state.json');
const CONNECTIONS_PATH = path.resolve(DATA_DIR, 'connections.json');

function assertInsideDataDir(targetPath: string): void {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path outside data directory');
  }
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  assertInsideDataDir(filePath);
  ensureDataDir();
  const tempPath = `${filePath}.${process.pid}.tmp`;
  assertInsideDataDir(tempPath);
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, filePath);
}

function safeReadJson<T>(filePath: string, fallback: T): T {
  assertInsideDataDir(filePath);
  try {
    if (!fs.existsSync(filePath)) {
      return fallback;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) {
      return fallback;
    }
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface PersistedCrawlerState {
  config: CrawlConfig;
  checkpoint: CrawlCheckpoint;
}

export const DEFAULT_CRAWL_CONFIG: CrawlConfig = {
  scrapeAllCategories: true,
  enabledSources: ['github', 'huggingface'],
  selectedPresetIds: [],
  customQuery: '',
  crawlSortBy: 'stars',
  minStars: 10,
  licenseMode: 'marketplace_safe',
  allowedLicenses: [...MARKETPLACE_SAFE_LICENSES],
  allowUnspecifiedLicense: false,
  requireScreenshots: true,
  requireLogo: true,
  requireDescription: true,
  maxItemsPerRun: 200,
  autoFailover: true,
  autoResumeOnReset: true,
  rotateSourcesEachBatch: true,
  webhookUrl: '',
  delayMs: 300,
};

export const DEFAULT_CHECKPOINT: CrawlCheckpoint = {
  presetIndex: 0,
  queryIndex: 0,
  page: 1,
  githubQueryIndex: 0,
  githubPage: 1,
  hfQueryIndex: 0,
  hfPage: 1,
  hfCursorUrl: null,
  nextSourceTurn: 'github',
  processedFullNames: [],
  lastQuery: null,
  savedAt: Date.now(),
};

export function loadCatalog(): CatalogItem[] {
  const raw = safeReadJson<Array<Partial<CatalogItem>>>(CATALOG_PATH, []);
  return raw.map((item) => {
    const id = item.id ?? '';
    const source = item.source ?? 'github';
    const fullName = item.fullName ?? '';
    const htmlUrl = item.htmlUrl ?? '';
    const stars = item.stars ?? 0;
    const likes = item.likes ?? stars;
    const forks = item.forks ?? 0;
    const scrapedAt = item.scrapedAt ?? new Date().toISOString();
    return {
      id,
      source,
      sources:
        Array.isArray(item.sources) && item.sources.length > 0
          ? item.sources
          : [
              {
                platform: source,
                id,
                fullName,
                url: htmlUrl,
                stars,
                likes,
                forks,
                scrapedAt,
              },
            ],
      mergedAliases:
        Array.isArray(item.mergedAliases) && item.mergedAliases.length > 0
          ? item.mergedAliases
          : [id],
      fullName,
      name: item.name ?? '',
      owner: item.owner ?? '',
      ownerAvatarUrl: item.ownerAvatarUrl ?? '',
      htmlUrl,
      homepageUrl: item.homepageUrl ?? null,
      description: item.description ?? '',
      readmeExcerpt: item.readmeExcerpt ?? '',
      category: item.category ?? 'Vibe Coded',
      topics: Array.isArray(item.topics) ? item.topics : [],
      language: item.language ?? null,
      license: normalizeLicenseId(item.license),
      stars,
      likes,
      forks,
      watchers: item.watchers ?? 0,
      openIssues: item.openIssues ?? 0,
      sizeKb: item.sizeKb ?? null,
      createdAt: item.createdAt ?? null,
      updatedAt: item.updatedAt ?? new Date().toISOString(),
      defaultBranch: item.defaultBranch ?? 'main',
      logoUrl: item.logoUrl ?? '',
      logoSource: item.logoSource ?? 'owner_avatar',
      screenshots: Array.isArray(item.screenshots) ? item.screenshots : [],
      vibeCodedSignal: Boolean(item.vibeCodedSignal),
      sdk: item.sdk ?? null,
      runtimeHardware: item.runtimeHardware ?? null,
      runtimeStage: item.runtimeStage ?? null,
      emoji: item.emoji ?? null,
      models: Array.isArray(item.models) ? item.models : [],
      datasets: Array.isArray(item.datasets) ? item.datasets : [],
      scrapedAt,
      scrapedVia: item.scrapedVia ?? 'GitHub',
    };
  });
}

export function saveCatalog(items: CatalogItem[]): void {
  atomicWriteJson(CATALOG_PATH, items);
}

export function loadCrawlerState(): PersistedCrawlerState {
  const loaded = safeReadJson<Partial<PersistedCrawlerState>>(STATE_PATH, {});
  return {
    config: {
      ...DEFAULT_CRAWL_CONFIG,
      ...(loaded.config ?? {}),
      enabledSources:
        Array.isArray(loaded.config?.enabledSources) && loaded.config.enabledSources.length > 0
          ? loaded.config.enabledSources
          : DEFAULT_CRAWL_CONFIG.enabledSources,
    },
    checkpoint: {
      ...DEFAULT_CHECKPOINT,
      ...(loaded.checkpoint ?? {}),
      processedFullNames: Array.isArray(loaded.checkpoint?.processedFullNames)
        ? loaded.checkpoint.processedFullNames
        : [],
    },
  };
}

export function saveCrawlerState(state: PersistedCrawlerState): void {
  atomicWriteJson(STATE_PATH, state);
}

export function loadConnectionsMeta(): ConnectionSlot[] {
  return safeReadJson<ConnectionSlot[]>(CONNECTIONS_PATH, []);
}

export function saveConnectionsMeta(slots: ConnectionSlot[]): void {
  // Never write raw secret tokens to disk; strip any sensitive fields before saving
  const sanitized = slots.map((slot) => ({
    ...slot,
    maskedToken: slot.maskedToken,
  }));
  atomicWriteJson(CONNECTIONS_PATH, sanitized);
}
