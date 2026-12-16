import crypto from 'crypto';
import type {
  CatalogItem,
  ConnectionSlot,
  CrawlCheckpoint,
  CrawlConfig,
  CrawlerRunStatus,
  CrawlerStatusSnapshot,
  CrawlLogEntry,
  MarketplaceCategory,
  PlatformSource,
} from '../src/types/crawler.ts';
import {
  CRAWL_PRESETS as GITHUB_PRESETS,
  extractRepositoryAssets,
  inspectTokenRateLimit,
  searchRepositoriesViaApi,
  searchRepositoriesViaDirectWeb,
  searchRepositoriesViaTrending,
  type SearchRepoCandidate,
} from './github-extractor.ts';
import {
  extractHfSpaceAssets,
  HF_CRAWL_PRESETS,
  searchHuggingFaceSpaces,
} from './huggingface-extractor.ts';
import {
  deduplicateCatalogList,
  findDuplicateMatch,
  isLicenseAllowed,
  mergeCatalogItems,
} from './licenses-and-dedup.ts';
import {
  DEFAULT_CHECKPOINT,
  loadCatalog,
  loadConnectionsMeta,
  loadCrawlerState,
  saveCatalog,
  saveConnectionsMeta,
  saveCrawlerState,
} from './storage.ts';

export const ALL_PRESETS = [...GITHUB_PRESETS, ...HF_CRAWL_PRESETS];

function maskToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface QueryTask {
  presetId: string;
  source: PlatformSource;
  category: MarketplaceCategory;
  query: string;
}

class CrawlerEngine {
  private catalog: CatalogItem[] = [];
  private catalogMap = new Map<string, CatalogItem>();
  private aliasToIdMap = new Map<string, string>();
  private config: CrawlConfig;
  private checkpoint: CrawlCheckpoint;
  private processedSet = new Set<string>();

  private connections: ConnectionSlot[] = [];
  private tokenSecrets = new Map<string, string>();

  private runStatus: CrawlerRunStatus = 'idle';
  private activeConnectionId: string | null = null;
  private abortRequested = false;
  private loopPromise: Promise<void> | null = null;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;

  private stats = {
    inspectedThisRun: 0,
    acceptedThisRun: 0,
    skippedThisRun: 0,
    mergedThisRun: 0,
    licenseFilteredThisRun: 0,
    failoverCount: 0,
    startedAt: null as number | null,
    waitingUntil: null as number | null,
  };
  private lastWebhookItemsCount = 0;

  private logs: CrawlLogEntry[] = [];
  private subscribers = new Set<(snapshot: CrawlerStatusSnapshot) => void>();

  constructor() {
    const loaded = loadCatalog();
    const deduped = deduplicateCatalogList(loaded);
    this.catalog = deduped.items;
    if (deduped.mergedCount > 0) {
      saveCatalog(this.catalog);
    }
    this.rebuildCatalogIndexes();

    const persisted = loadCrawlerState();
    this.config = persisted.config;
    this.checkpoint = persisted.checkpoint;
    this.processedSet = new Set(this.checkpoint.processedFullNames);

    this.initConnections();
    this.addLog(
      'info',
      `Loaded ${this.catalog.length} unique marketplace items (${deduped.mergedCount} duplicates merged).`,
    );
  }

  private rebuildCatalogIndexes(): void {
    this.catalogMap.clear();
    this.aliasToIdMap.clear();
    for (const item of this.catalog) {
      this.catalogMap.set(item.id, item);
      this.aliasToIdMap.set(item.id, item.id);
      for (const alias of item.mergedAliases ?? []) {
        this.aliasToIdMap.set(alias, item.id);
      }
      for (const src of item.sources ?? []) {
        this.aliasToIdMap.set(src.id, item.id);
      }
    }
  }

  private initConnections(): void {
    const savedMeta = loadConnectionsMeta();
    const byId = new Map(savedMeta.map((s) => [s.id, s]));

    const slots: ConnectionSlot[] = [];

    const envTokensRaw = [
      process.env.GITHUB_TOKEN ?? '',
      ...(process.env.GITHUB_TOKENS ?? '').split(','),
    ]
      .map((t) => t.trim())
      .filter(Boolean);

    const uniqueEnvTokens = Array.from(new Set(envTokensRaw));
    uniqueEnvTokens.forEach((tok, idx) => {
      const id = `env-pat-${idx + 1}`;
      this.tokenSecrets.set(id, tok);
      const prev = byId.get(id);
      slots.push({
        id,
        label: `GitHub Env Token #${idx + 1}`,
        source: 'github',
        type: 'pat',
        maskedToken: maskToken(tok),
        status: 'ready',
        rateLimitRemaining: prev?.rateLimitRemaining ?? 5000,
        rateLimitLimit: prev?.rateLimitLimit ?? 5000,
        searchRemaining: prev?.searchRemaining ?? 30,
        searchLimit: prev?.searchLimit ?? 30,
        rateLimitResetAt: null,
        requestsMade: prev?.requestsMade ?? 0,
        lastUsedAt: prev?.lastUsedAt ?? null,
        lastError: null,
        enabled: prev?.enabled ?? true,
        priority: idx + 1,
      });
    });

    const prevUnauth = byId.get('unauth-api');
    slots.push({
      id: 'unauth-api',
      label: 'GitHub Public REST API',
      source: 'github',
      type: 'unauthenticated_api',
      status: 'ready',
      rateLimitRemaining: prevUnauth?.rateLimitRemaining ?? 60,
      rateLimitLimit: 60,
      searchRemaining: prevUnauth?.searchRemaining ?? 10,
      searchLimit: 10,
      rateLimitResetAt: prevUnauth?.rateLimitResetAt ?? null,
      requestsMade: prevUnauth?.requestsMade ?? 0,
      lastUsedAt: prevUnauth?.lastUsedAt ?? null,
      lastError: null,
      enabled: prevUnauth?.enabled ?? true,
      priority: 50,
    });

    const prevWeb = byId.get('direct-web');
    slots.push({
      id: 'direct-web',
      label: 'GitHub Direct Web & Raw',
      source: 'github',
      type: 'direct_web',
      status: 'ready',
      rateLimitRemaining: null,
      rateLimitLimit: null,
      searchRemaining: null,
      searchLimit: null,
      rateLimitResetAt: prevWeb?.rateLimitResetAt ?? null,
      requestsMade: prevWeb?.requestsMade ?? 0,
      lastUsedAt: prevWeb?.lastUsedAt ?? null,
      lastError: null,
      enabled: prevWeb?.enabled ?? true,
      priority: 80,
    });

    const prevTrending = byId.get('github-trending');
    slots.push({
      id: 'github-trending',
      label: 'GitHub Trending Feed',
      source: 'github',
      type: 'github_trending',
      status: 'ready',
      rateLimitRemaining: null,
      rateLimitLimit: null,
      searchRemaining: null,
      searchLimit: null,
      rateLimitResetAt: prevTrending?.rateLimitResetAt ?? null,
      requestsMade: prevTrending?.requestsMade ?? 0,
      lastUsedAt: prevTrending?.lastUsedAt ?? null,
      lastError: null,
      enabled: prevTrending?.enabled ?? true,
      priority: 90,
    });

    const envHfToken = (process.env.HF_TOKEN ?? '').trim();
    if (envHfToken) {
      this.tokenSecrets.set('hf-spaces-api', envHfToken);
    }
    const prevHf = byId.get('hf-spaces-api');
    slots.push({
      id: 'hf-spaces-api',
      label: 'Hugging Face Spaces API',
      source: 'huggingface',
      type: 'hf_spaces_api',
      maskedToken: envHfToken ? maskToken(envHfToken) : undefined,
      status: 'ready',
      rateLimitRemaining: null,
      rateLimitLimit: null,
      searchRemaining: null,
      searchLimit: null,
      rateLimitResetAt: prevHf?.rateLimitResetAt ?? null,
      requestsMade: prevHf?.requestsMade ?? 0,
      lastUsedAt: prevHf?.lastUsedAt ?? null,
      lastError: null,
      enabled: prevHf?.enabled ?? true,
      priority: 55,
    });

    this.connections = slots.sort((a, b) => a.priority - b.priority);
    this.refreshCooldowns();
    saveConnectionsMeta(this.connections);
  }

  private refreshCooldowns(): void {
    const now = Date.now();
    for (const conn of this.connections) {
      if (conn.status === 'rate_limited' && conn.rateLimitResetAt && conn.rateLimitResetAt <= now) {
        conn.status = conn.enabled ? 'ready' : 'disabled';
        conn.rateLimitResetAt = null;
        conn.lastError = null;
        if (conn.type === 'pat') {
          conn.searchRemaining = conn.searchLimit ?? 30;
        } else if (conn.type === 'unauthenticated_api') {
          conn.searchRemaining = 10;
        }
        this.addLog(
          'info',
          `Cooldown expired: ${conn.label} is ready again in rotation.`,
          undefined,
          conn.label,
        );
      }
    }
  }

  public subscribe(fn: (snapshot: CrawlerStatusSnapshot) => void): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const fn of this.subscribers) {
      try {
        fn(snap);
      } catch {
        // Ignore closed SSE client
      }
    }
  }

  private addLog(
    level: CrawlLogEntry['level'],
    message: string,
    repo?: string,
    connectionLabel?: string,
  ): void {
    const entry: CrawlLogEntry = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      level,
      message,
      repo,
      connectionLabel,
    };
    this.logs.unshift(entry);
    if (this.logs.length > 140) {
      this.logs.length = 140;
    }
    this.notify();
  }

  public getSnapshot(): CrawlerStatusSnapshot {
    this.refreshCooldowns();
    const activeConn = this.connections.find((c) => c.id === this.activeConnectionId) ?? null;
    const githubCount = this.catalog.filter((i) =>
      i.sources?.some((s) => s.platform === 'github') || i.source === 'github',
    ).length;
    const huggingfaceCount = this.catalog.filter((i) =>
      i.sources?.some((s) => s.platform === 'huggingface') || i.source === 'huggingface',
    ).length;
    const mergedCount = this.catalog.filter((i) => (i.sources?.length ?? 1) > 1).length;

    return {
      runStatus: this.runStatus,
      activeConnectionId: this.activeConnectionId,
      activeConnectionLabel: activeConn?.label ?? null,
      config: this.config,
      checkpoint: {
        ...this.checkpoint,
        processedFullNames: this.checkpoint.processedFullNames.slice(-50),
      },
      stats: {
        ...this.stats,
        catalogCount: this.catalog.length,
        githubCount,
        huggingfaceCount,
        mergedCount,
      },
      logs: this.logs,
    };
  }

  public getConnections(): ConnectionSlot[] {
    this.refreshCooldowns();
    return this.connections.map((c) => ({ ...c }));
  }

  public getCatalog(): CatalogItem[] {
    return this.catalog;
  }

  public deduplicateNow(): { mergedCount: number; total: number } {
    const res = deduplicateCatalogList(this.catalog);
    this.catalog = res.items;
    this.rebuildCatalogIndexes();
    saveCatalog(this.catalog);
    if (res.mergedCount > 0) {
      this.addLog(
        'success',
        `Deduplicated catalog: merged ${res.mergedCount} duplicate entries (${this.catalog.length} unique items).`,
      );
    } else {
      this.addLog('info', `Catalog checked: 0 duplicates found (${this.catalog.length} unique items).`);
    }
    this.notify();
    return { mergedCount: res.mergedCount, total: this.catalog.length };
  }

  public updateConfig(partial: Partial<CrawlConfig>): CrawlConfig {
    const cleanPartial: Partial<CrawlConfig> = {};
    for (const [k, v] of Object.entries(partial)) {
      if (v !== undefined) {
        (cleanPartial as Record<string, unknown>)[k] = v;
      }
    }

    const webhookUrl =
      typeof cleanPartial.webhookUrl === 'string'
        ? cleanPartial.webhookUrl.trim()
        : this.config.webhookUrl;
    if (webhookUrl && !isSafeWebhookUrl(webhookUrl)) {
      throw new Error('Webhook URL must be a valid public http:// or https:// endpoint.');
    }

    let nextMaxItems = this.config.maxItemsPerRun;
    if (cleanPartial.maxItemsPerRun !== undefined) {
      const parsed = Number(cleanPartial.maxItemsPerRun);
      nextMaxItems = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
    }

    const sortChanged =
      cleanPartial.crawlSortBy !== undefined &&
      cleanPartial.crawlSortBy !== this.config.crawlSortBy;
    const scopeChanged =
      cleanPartial.scrapeAllCategories !== undefined &&
      cleanPartial.scrapeAllCategories !== this.config.scrapeAllCategories;

    this.config = {
      ...this.config,
      ...cleanPartial,
      webhookUrl,
      minStars: Math.max(0, Number(cleanPartial.minStars ?? this.config.minStars) || 0),
      maxItemsPerRun: nextMaxItems,
      delayMs: Math.min(
        5000,
        Math.max(100, Number(cleanPartial.delayMs ?? this.config.delayMs) || 300),
      ),
    };

    if (sortChanged || scopeChanged) {
      this.checkpoint.githubQueryIndex = 0;
      this.checkpoint.githubPage = 1;
      this.checkpoint.hfQueryIndex = 0;
      this.checkpoint.hfPage = 1;
      this.checkpoint.hfCursorUrl = null;
      this.checkpoint.queryIndex = 0;
      this.checkpoint.page = 1;
      this.addLog(
        'info',
        `Updated crawl order to "${this.config.crawlSortBy}" — queue reset to #1 top page.`,
      );
    }

    this.persistState();
    this.notify();
    return this.config;
  }

  public async addPatConnection(
    label: string,
    token: string,
    source: PlatformSource = 'github',
  ): Promise<ConnectionSlot> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      throw new Error('Token cannot be empty.');
    }

    if (source === 'huggingface') {
      const res = await fetch('https://huggingface.co/api/whoami-v2', {
        headers: { Authorization: `Bearer ${cleanToken}` },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) {
        throw new Error(`Hugging Face token check failed (HTTP ${res.status}).`);
      }
      const id = `hf-pat-${crypto.randomUUID().slice(0, 8)}`;
      this.tokenSecrets.set(id, cleanToken);
      const slot: ConnectionSlot = {
        id,
        label: label.trim() || 'Hugging Face Token',
        source: 'huggingface',
        type: 'hf_spaces_api',
        maskedToken: maskToken(cleanToken),
        status: 'ready',
        rateLimitRemaining: null,
        rateLimitLimit: null,
        searchRemaining: null,
        searchLimit: null,
        rateLimitResetAt: null,
        requestsMade: 0,
        lastUsedAt: null,
        lastError: null,
        enabled: true,
        priority: 45,
      };
      this.connections.push(slot);
      this.connections.sort((a, b) => a.priority - b.priority);
      saveConnectionsMeta(this.connections);
      this.addLog('success', `Added Hugging Face connection "${slot.label}".`, undefined, slot.label);
      this.notify();
      return slot;
    }

    const cleanLabel =
      label.trim() ||
      `GitHub Token #${this.connections.filter((c) => c.type === 'pat').length + 1}`;

    const probe = await inspectTokenRateLimit(cleanToken);
    if (!probe.ok) {
      throw new Error(probe.error || 'Token verification failed against GitHub API.');
    }

    const id = `pat-${crypto.randomUUID().slice(0, 8)}`;
    this.tokenSecrets.set(id, cleanToken);

    const existingPatCount = this.connections.filter((c) => c.type === 'pat').length;
    const isLimited = probe.searchRemaining === 0 || probe.coreRemaining === 0;
    const slot: ConnectionSlot = {
      id,
      label: cleanLabel,
      source: 'github',
      type: 'pat',
      maskedToken: maskToken(cleanToken),
      status: isLimited ? 'rate_limited' : 'ready',
      rateLimitRemaining: probe.coreRemaining,
      rateLimitLimit: probe.coreLimit,
      searchRemaining: probe.searchRemaining,
      searchLimit: probe.searchLimit,
      rateLimitResetAt: isLimited ? probe.searchResetAt ?? probe.coreResetAt : null,
      requestsMade: 0,
      lastUsedAt: null,
      lastError: null,
      enabled: true,
      priority: 10 + existingPatCount,
    };

    this.connections.push(slot);
    this.connections.sort((a, b) => a.priority - b.priority);
    saveConnectionsMeta(this.connections);
    this.addLog(
      'success',
      `Added connection "${slot.label}" (${slot.searchRemaining ?? '?'} search / ${slot.rateLimitRemaining ?? '?'} core remaining).`,
      undefined,
      slot.label,
    );

    if (this.runStatus === 'waiting_reset' && slot.status === 'ready') {
      this.addLog('info', 'New healthy connection available — resuming scrape immediately.', undefined, slot.label);
      this.start();
    }

    this.notify();
    return slot;
  }

  public async probeConnection(id: string): Promise<ConnectionSlot> {
    const slot = this.connections.find((c) => c.id === id);
    if (!slot) throw new Error('Connection not found.');

    if (slot.type === 'direct_web' || slot.type === 'github_trending' || slot.type === 'hf_spaces_api') {
      slot.status = slot.enabled ? 'ready' : 'disabled';
      slot.lastError = null;
      saveConnectionsMeta(this.connections);
      this.notify();
      return slot;
    }

    const token = slot.type === 'pat' ? this.tokenSecrets.get(slot.id) : undefined;
    if (slot.type === 'pat' && !token) {
      slot.status = 'error';
      slot.lastError = 'Token secret unavailable (re-enter token).';
      saveConnectionsMeta(this.connections);
      this.notify();
      return slot;
    }

    const probe = await inspectTokenRateLimit(token);
    if (!probe.ok) {
      slot.status = 'error';
      slot.lastError = probe.error ?? 'Probe failed';
    } else {
      slot.rateLimitRemaining = probe.coreRemaining;
      slot.rateLimitLimit = probe.coreLimit;
      slot.searchRemaining = probe.searchRemaining;
      slot.searchLimit = probe.searchLimit;
      const limited = probe.searchRemaining === 0 || probe.coreRemaining === 0;
      slot.status = !slot.enabled ? 'disabled' : limited ? 'rate_limited' : 'ready';
      slot.rateLimitResetAt = limited ? probe.searchResetAt ?? probe.coreResetAt : null;
      slot.lastError = null;
    }

    saveConnectionsMeta(this.connections);
    this.notify();
    return slot;
  }

  public toggleConnection(id: string, enabled: boolean): ConnectionSlot {
    const slot = this.connections.find((c) => c.id === id);
    if (!slot) throw new Error('Connection not found.');
    slot.enabled = enabled;
    slot.status = enabled
      ? slot.rateLimitResetAt && slot.rateLimitResetAt > Date.now()
        ? 'rate_limited'
        : 'ready'
      : 'disabled';
    saveConnectionsMeta(this.connections);
    this.notify();
    return slot;
  }

  public removeConnection(id: string): void {
    const slot = this.connections.find((c) => c.id === id);
    if (!slot) return;
    if (['unauth-api', 'direct-web', 'github-trending', 'hf-spaces-api'].includes(slot.id)) {
      throw new Error('Built-in connections cannot be deleted (you can disable them instead).');
    }
    this.tokenSecrets.delete(id);
    this.connections = this.connections.filter((c) => c.id !== id);
    saveConnectionsMeta(this.connections);
    this.addLog('info', `Removed connection "${slot.label}".`);
    this.notify();
  }

  public deleteCatalogItem(id: string): boolean {
    if (!this.catalogMap.has(id)) return false;
    this.catalog = this.catalog.filter((item) => item.id !== id);
    this.rebuildCatalogIndexes();
    saveCatalog(this.catalog);
    this.notify();
    return true;
  }

  public clearCatalog(): void {
    this.catalog = [];
    this.catalogMap.clear();
    this.aliasToIdMap.clear();
    saveCatalog(this.catalog);
    this.addLog('warn', 'Cleared all items from marketplace catalog.');
    this.notify();
  }

  public resetCheckpoint(): void {
    if (this.runStatus === 'running') {
      this.pause();
    }
    this.checkpoint = { ...DEFAULT_CHECKPOINT, savedAt: Date.now() };
    this.processedSet.clear();
    this.stats = {
      inspectedThisRun: 0,
      acceptedThisRun: 0,
      skippedThisRun: 0,
      mergedThisRun: 0,
      licenseFilteredThisRun: 0,
      failoverCount: 0,
      startedAt: null,
      waitingUntil: null,
    };
    this.persistState();
    this.addLog('info', 'Reset GitHub & Hugging Face crawl checkpoints to start.');
    this.notify();
  }

  public async scrapeSingleRepo(repoInput: string): Promise<{ item: CatalogItem; added: boolean; merged: boolean }> {
    const raw = repoInput.trim();
    const isHf = /^hf:/i.test(raw) || /huggingface\.co\/spaces\//i.test(raw);

    let extracted: CatalogItem;
    let viaLabel = 'Direct';

    if (isHf) {
      const cleanedHf = raw
        .replace(/^hf:/i, '')
        .replace(/^https?:\/\/huggingface\.co\/spaces\//i, '')
        .split(/[?#]/)[0]
        .replace(/^\/+|\/+$/g, '');
      const parts = cleanedHf.split('/').filter(Boolean);
      const slugPattern = /^[A-Za-z0-9_.-]{1,120}$/;
      if (parts.length < 2 || !slugPattern.test(parts[0]) || !slugPattern.test(parts[1])) {
        throw new Error('Enter a valid Hugging Face Space like "hf:owner/space" or https://huggingface.co/spaces/owner/space.');
      }
      const spaceId = `${parts[0]}/${parts[1]}`;
      const res = await fetch(`https://huggingface.co/api/spaces/${spaceId}`, {
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) {
        throw new Error(`Hugging Face Space "${spaceId}" not found (HTTP ${res.status}).`);
      }
      const spaceData = (await res.json()) as { id: string };
      viaLabel = 'Hugging Face Spaces API';
      extracted = await extractHfSpaceAssets({
        space: spaceData,
        fallbackCategory: 'AI & Agents',
        scrapedVia: viaLabel,
      });
    } else {
      const cleaned = raw
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .split(/[?#]/)[0]
        .replace(/^\/+|\/+$/g, '');
      const parts = cleaned.split('/').filter(Boolean);
      const slugPattern = /^[A-Za-z0-9_.-]{1,100}$/;
      if (
        parts.length < 2 ||
        !slugPattern.test(parts[0]) ||
        !slugPattern.test(parts[1]) ||
        parts[0] === '.' ||
        parts[0] === '..' ||
        parts[1] === '.' ||
        parts[1] === '..'
      ) {
        throw new Error('Enter a GitHub repo ("owner/repo") or Hugging Face Space ("hf:owner/space").');
      }
      const fullName = `${parts[0]}/${parts[1]}`;
      const conn = this.pickBestConnection('github');
      viaLabel = conn?.label ?? 'GitHub Direct Web & Raw';

      let candidate: SearchRepoCandidate = {
        fullName,
        name: parts[1],
        owner: parts[0],
        ownerAvatarUrl: `https://github.com/${parts[0]}.png?size=128`,
        htmlUrl: `https://github.com/${fullName}`,
        homepageUrl: null,
        description: '',
        topics: [],
        language: null,
        license: null,
        stars: 0,
        forks: 0,
        watchers: 0,
        openIssues: 0,
        sizeKb: null,
        createdAt: null,
        updatedAt: new Date().toISOString(),
        defaultBranch: 'HEAD',
      };

      if (conn && (conn.type === 'pat' || conn.type === 'unauthenticated_api')) {
        const token = conn.type === 'pat' ? this.tokenSecrets.get(conn.id) : undefined;
        try {
          const headers: Record<string, string> = {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'RepoHarvester-MarketplaceCrawler/1.0',
          };
          if (token) headers.Authorization = `Bearer ${token}`;
          const res = await fetch(`https://api.github.com/repos/${fullName}`, {
            headers,
            signal: AbortSignal.timeout(9000),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              full_name: string;
              name: string;
              owner: { login: string; avatar_url: string };
              html_url: string;
              homepage: string | null;
              description: string | null;
              topics?: string[];
              language: string | null;
              license?: { spdx_id?: string | null; name?: string | null } | null;
              stargazers_count: number;
              forks_count: number;
              watchers_count?: number;
              open_issues_count?: number;
              size?: number;
              created_at?: string;
              updated_at: string;
              pushed_at?: string;
              default_branch: string;
            };
            candidate = {
              fullName: data.full_name,
              name: data.name,
              owner: data.owner.login,
              ownerAvatarUrl: data.owner.avatar_url,
              htmlUrl: data.html_url,
              homepageUrl: data.homepage,
              description: (data.description ?? '').trim(),
              topics: data.topics ?? [],
              language: data.language,
              license: data.license?.spdx_id || data.license?.name || null,
              stars: data.stargazers_count,
              forks: data.forks_count,
              watchers: data.watchers_count ?? data.stargazers_count,
              openIssues: data.open_issues_count ?? 0,
              sizeKb: typeof data.size === 'number' ? data.size : null,
              createdAt: data.created_at ?? null,
              updatedAt: data.pushed_at ?? data.updated_at,
              defaultBranch: data.default_branch,
            };
          }
        } catch {
          // Fallback to HTML enrichment
        }
      }

      extracted = await extractRepositoryAssets({
        candidate,
        fallbackCategory: 'Vibe Coded',
        scrapedVia: viaLabel,
        enrichFromHtml: true,
      });
    }

    const { storedItem, added, merged } = this.upsertWithDedup(extracted);
    this.processedSet.add(extracted.id);
    this.persistState();

    this.addLog(
      'success',
      merged
        ? `Merged ${extracted.fullName} into unified listing "${storedItem.fullName}" (${storedItem.sources.length} sources).`
        : `Scraped ${storedItem.fullName}: ${storedItem.screenshots.length} shot(s), license ${storedItem.license ?? 'Unspecified'}.`,
      storedItem.fullName,
      viaLabel,
    );
    return { item: storedItem, added, merged };
  }

  private upsertWithDedup(incoming: CatalogItem): {
    storedItem: CatalogItem;
    added: boolean;
    merged: boolean;
  } {
    const exactId = this.aliasToIdMap.get(incoming.id);
    if (exactId && this.catalogMap.has(exactId)) {
      const existing = this.catalogMap.get(exactId)!;
      const mergedItem = mergeCatalogItems(existing, incoming);
      const idx = this.catalog.findIndex((c) => c.id === existing.id);
      if (idx >= 0) this.catalog[idx] = mergedItem;
      this.rebuildCatalogIndexes();
      saveCatalog(this.catalog);
      return { storedItem: mergedItem, added: false, merged: true };
    }

    const dupMatch = findDuplicateMatch(incoming, this.catalog);
    if (dupMatch) {
      const mergedItem = mergeCatalogItems(dupMatch, incoming);
      const idx = this.catalog.findIndex((c) => c.id === dupMatch.id);
      if (idx >= 0) this.catalog[idx] = mergedItem;
      this.rebuildCatalogIndexes();
      saveCatalog(this.catalog);
      return { storedItem: mergedItem, added: false, merged: true };
    }

    this.catalog.unshift(incoming);
    this.rebuildCatalogIndexes();
    saveCatalog(this.catalog);
    return { storedItem: incoming, added: true, merged: false };
  }

  private persistState(): void {
    this.checkpoint.savedAt = Date.now();
    this.checkpoint.processedFullNames = Array.from(this.processedSet).slice(-3500);
    saveCrawlerState({
      config: this.config,
      checkpoint: this.checkpoint,
    });
  }

  private buildQueueForSource(source: PlatformSource): QueryTask[] {
    const pool = source === 'github' ? GITHUB_PRESETS : HF_CRAWL_PRESETS;
    const tasks: QueryTask[] = [];

    // When sweeping all GitHub categories sorted by stars or forks, start with global top-tier queries
    // so repositories with 500k -> 100k -> 50k+ stars/forks are harvested first instead of narrow topics.
    if (source === 'github' && this.config.scrapeAllCategories) {
      const minStars = Math.max(0, this.config.minStars);
      if (this.config.crawlSortBy === 'stars') {
        const starTiers: Array<{ min: number; max: number | null }> = [
          { min: 100000, max: null },
          { min: 50000, max: 99999 },
          { min: 20000, max: 49999 },
          { min: 5000, max: 19999 },
          { min: 1000, max: 4999 },
        ];
        for (const tier of starTiers) {
          if (tier.max !== null && minStars > tier.max) continue;
          const low = Math.max(minStars, tier.min);
          const query = tier.max === null ? `stars:>=${low}` : `stars:${low}..${tier.max}`;
          tasks.push({
            presetId: 'gh-global-stars',
            source: 'github',
            category: 'DevTools & Code',
            query,
          });
        }
      } else if (this.config.crawlSortBy === 'forks') {
        const forkTiers = ['forks:>=25000', 'forks:10000..24999', 'forks:2500..9999'];
        for (const q of forkTiers) {
          tasks.push({
            presetId: 'gh-global-forks',
            source: 'github',
            category: 'DevTools & Code',
            query: q,
          });
        }
      }
    }

    if (this.config.scrapeAllCategories || this.config.selectedPresetIds.length === 0) {
      for (const preset of pool) {
        for (const query of preset.queries) {
          tasks.push({ presetId: preset.id, source, category: preset.category, query });
        }
      }
    } else {
      const selected = pool.filter((p) => this.config.selectedPresetIds.includes(p.id));
      const activePool = selected.length > 0 ? selected : pool;
      for (const preset of activePool) {
        for (const query of preset.queries) {
          tasks.push({ presetId: preset.id, source, category: preset.category, query });
        }
      }
    }

    const custom = this.config.customQuery.trim();
    if (custom) {
      for (const q of custom.split(',').map((s) => s.trim()).filter(Boolean)) {
        tasks.push({
          presetId: 'custom',
          source,
          category: source === 'github' ? 'Vibe Coded' : 'AI & Agents',
          query: q,
        });
      }
    }

    return tasks;
  }

  private pickBestConnection(source: PlatformSource): ConnectionSlot | null {
    this.refreshCooldowns();
    const candidates = this.connections
      .filter((c) => {
        if (c.source !== source) return false;
        if (!c.enabled) return false;
        if (c.status === 'rate_limited' || c.status === 'disabled') return false;
        if (c.type === 'pat' && !this.tokenSecrets.has(c.id)) return false;
        return true;
      })
      .sort((a, b) => {
        // When user explicitly selects 'trending' sort on GitHub, prioritize trending feed or PATs
        if (source === 'github' && this.config.crawlSortBy === 'trending') {
          if (a.type === 'github_trending' && b.type !== 'pat') return -1;
          if (b.type === 'github_trending' && a.type !== 'pat') return 1;
        }
        return a.priority - b.priority;
      });

    return candidates[0] ?? null;
  }

  public start(): void {
    if (this.runStatus === 'running') return;
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }

    this.abortRequested = false;
    this.runStatus = 'running';
    this.stats.startedAt = this.stats.startedAt ?? Date.now();
    this.stats.waitingUntil = null;
    if (this.config.maxItemsPerRun > 0 && this.stats.acceptedThisRun >= this.config.maxItemsPerRun) {
      this.stats.inspectedThisRun = 0;
      this.stats.acceptedThisRun = 0;
      this.stats.skippedThisRun = 0;
      this.stats.mergedThisRun = 0;
      this.stats.licenseFilteredThisRun = 0;
      this.lastWebhookItemsCount = 0;
    }

    const batchDesc = this.config.maxItemsPerRun > 0 ? `limit ${this.config.maxItemsPerRun}` : 'unlimited';
    this.addLog(
      'info',
      `Starting crawl sorted by ${this.config.crawlSortBy} (${batchDesc}, ${this.config.licenseMode === 'marketplace_safe' ? 'Marketplace-Safe licenses' : this.config.licenseMode}).`,
    );
    this.notify();

    this.loopPromise = this.runLoop().finally(() => {
      this.loopPromise = null;
    });
  }

  public pause(): void {
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
    this.abortRequested = true;
    if (this.runStatus === 'running' || this.runStatus === 'waiting_reset') {
      this.runStatus = 'paused';
      this.stats.waitingUntil = null;
      this.persistState();
      this.addLog('warn', 'Crawler paused. Multi-source checkpoints and catalog saved.');
      this.notify();
    }
  }

  private pickNextSourceAndConnection(): { source: PlatformSource; conn: ConnectionSlot } | null {
    const enabledSources =
      this.config.enabledSources.length > 0
        ? this.config.enabledSources
        : (['github', 'huggingface'] as PlatformSource[]);

    const preferred: PlatformSource = enabledSources.includes(this.checkpoint.nextSourceTurn)
      ? this.checkpoint.nextSourceTurn
      : enabledSources[0];
    const secondary: PlatformSource | undefined = enabledSources.find((s) => s !== preferred);

    const primaryConn = this.pickBestConnection(preferred);
    if (primaryConn) {
      return { source: preferred, conn: primaryConn };
    }

    if (secondary) {
      const secondaryConn = this.pickBestConnection(secondary);
      if (secondaryConn) {
        return { source: secondary, conn: secondaryConn };
      }
    }

    return null;
  }

  private async notifyWebhookIfConfigured(): Promise<void> {
    if (!this.config.webhookUrl || !isSafeWebhookUrl(this.config.webhookUrl)) return;
    if (this.stats.acceptedThisRun === 0 && this.stats.mergedThisRun === 0) return;

    try {
      await fetch(this.config.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'catalog.updated',
          totalCatalogCount: this.catalog.length,
          acceptedThisRun: this.stats.acceptedThisRun,
          mergedThisRun: this.stats.mergedThisRun,
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(6000),
      });
      this.addLog('info', `Triggered marketplace sync webhook.`);
    } catch {
      this.addLog('warn', `Marketplace webhook delivery failed (will retry on next batch).`);
    }
  }

  private async runLoop(): Promise<void> {
    while (!this.abortRequested) {
      if (this.config.maxItemsPerRun > 0 && this.stats.acceptedThisRun >= this.config.maxItemsPerRun) {
        this.runStatus = 'completed';
        this.activeConnectionId = null;
        this.persistState();
        this.addLog(
          'success',
          `Reached batch target of ${this.config.maxItemsPerRun} verified items (${this.catalog.length} unique in catalog).`,
        );
        await this.notifyWebhookIfConfigured();
        this.notify();
        return;
      }

      const nextPick = this.pickNextSourceAndConnection();
      if (!nextPick) {
        this.handleAllConnectionsExhausted();
        return;
      }

      const { source, conn } = nextPick;
      const enabledSources =
        this.config.enabledSources.length > 0
          ? this.config.enabledSources
          : (['github', 'huggingface'] as PlatformSource[]);

      if (this.config.rotateSourcesEachBatch && enabledSources.length > 1) {
        this.checkpoint.nextSourceTurn = source === 'github' ? 'huggingface' : 'github';
      }

      this.activeConnectionId = conn.id;
      for (const c of this.connections) {
        if (c.status === 'active' && c.id !== conn.id) {
          c.status = c.enabled ? 'ready' : 'disabled';
        }
      }
      conn.status = 'active';
      this.notify();

      if (source === 'github') {
        await this.processGithubBatch(conn);
      } else {
        await this.processHuggingFaceBatch(conn);
      }

      // Periodically dispatch webhook in unlimited runs every 25 new/merged items
      const totalNewOrMerged = this.stats.acceptedThisRun + this.stats.mergedThisRun;
      if (this.config.maxItemsPerRun === 0 && totalNewOrMerged - this.lastWebhookItemsCount >= 25) {
        this.lastWebhookItemsCount = totalNewOrMerged;
        await this.notifyWebhookIfConfigured();
      }
    }
  }

  private async processGithubBatch(conn: ConnectionSlot): Promise<void> {
    const queue = this.buildQueueForSource('github');
    if (this.checkpoint.githubQueryIndex >= queue.length) {
      this.checkpoint.githubQueryIndex = 0;
      this.checkpoint.githubPage = 1;
    }

    const task = queue[this.checkpoint.githubQueryIndex];
    this.checkpoint.lastQuery = `GH (${this.config.crawlSortBy}): ${task.query}`;

    try {
      const token = conn.type === 'pat' ? this.tokenSecrets.get(conn.id) : undefined;
      conn.requestsMade += 1;
      conn.lastUsedAt = Date.now();

      const searchResult =
        conn.type === 'github_trending'
          ? await searchRepositoriesViaTrending({
              page: this.checkpoint.githubPage,
              minStars: this.config.minStars,
            })
          : conn.type === 'direct_web'
            ? await searchRepositoriesViaDirectWeb({
                query: task.query,
                minStars: this.config.minStars,
                page: this.checkpoint.githubPage,
                sortBy: this.config.crawlSortBy,
              })
            : await searchRepositoriesViaApi({
                query: task.query,
                minStars: this.config.minStars,
                page: this.checkpoint.githubPage,
                sortBy: this.config.crawlSortBy,
                token,
              });

      if (conn.type === 'pat' || conn.type === 'unauthenticated_api') {
        conn.searchRemaining = searchResult.rateLimit.remaining;
        conn.searchLimit = searchResult.rateLimit.limit;
      }

      if (searchResult.rateLimit.isRateLimited) {
        conn.status = 'rate_limited';
        conn.rateLimitResetAt = searchResult.rateLimit.resetAt ?? Date.now() + 62_000;
        conn.lastError = 'Rate limit reached (auto-cooling in background)';
        saveConnectionsMeta(this.connections);
        this.persistState();

        this.stats.failoverCount += 1;
        const nextPick = this.pickNextSourceAndConnection();
        this.addLog(
          'warn',
          `Limit hit on ${conn.label}. Saved checkpoint & rotating immediately${nextPick ? ` to ${nextPick.conn.label}` : ''} (zero wait).`,
          undefined,
          conn.label,
        );
        return;
      }

      saveConnectionsMeta(this.connections);

      for (const candidate of searchResult.candidates) {
        if (
          this.abortRequested ||
          (this.config.maxItemsPerRun > 0 && this.stats.acceptedThisRun >= this.config.maxItemsPerRun)
        ) {
          break;
        }

        const key = `gh:${candidate.fullName.toLowerCase()}`;
        if (this.processedSet.has(key) || this.aliasToIdMap.has(key)) continue;

        this.processedSet.add(key);
        this.stats.inspectedThisRun += 1;

        const item = await extractRepositoryAssets({
          candidate,
          fallbackCategory: task.category,
          scrapedVia: conn.label,
          enrichFromHtml: conn.type !== 'pat',
        });

        this.evaluateAndStoreItem(item, conn.label);
        await sleep(this.config.delayMs);
      }

      if (!this.abortRequested) {
        if (searchResult.hasNextPage && searchResult.candidates.length > 0) {
          this.checkpoint.githubPage += 1;
        } else {
          this.checkpoint.githubQueryIndex = (this.checkpoint.githubQueryIndex + 1) % queue.length;
          this.checkpoint.githubPage = 1;
        }
        this.checkpoint.queryIndex = this.checkpoint.githubQueryIndex;
        this.checkpoint.page = this.checkpoint.githubPage;
        this.persistState();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub batch error';
      conn.lastError = msg;
      conn.status = 'rate_limited';
      conn.rateLimitResetAt = Date.now() + 25_000;
      this.stats.failoverCount += 1;
      saveConnectionsMeta(this.connections);
      this.persistState();
      this.addLog('warn', `Error on ${conn.label} (${msg}) — rotating immediately.`, undefined, conn.label);
    }
  }

  private async processHuggingFaceBatch(conn: ConnectionSlot): Promise<void> {
    const queue = this.buildQueueForSource('huggingface');
    if (this.checkpoint.hfQueryIndex >= queue.length) {
      this.checkpoint.hfQueryIndex = 0;
      this.checkpoint.hfPage = 1;
      this.checkpoint.hfCursorUrl = null;
    }

    const task = queue[this.checkpoint.hfQueryIndex];
    this.checkpoint.lastQuery = `HF (${this.config.crawlSortBy}): ${task.query || 'All Spaces'}`;

    try {
      const token = this.tokenSecrets.get(conn.id);
      conn.requestsMade += 1;
      conn.lastUsedAt = Date.now();

      const res = await searchHuggingFaceSpaces({
        query: task.query,
        minLikes: this.config.minStars,
        sortBy: this.config.crawlSortBy,
        cursorUrl: this.checkpoint.hfCursorUrl,
        token,
      });

      if (res.isRateLimited) {
        conn.status = 'rate_limited';
        conn.rateLimitResetAt = res.resetAt ?? Date.now() + 25_000;
        conn.lastError = 'Hugging Face API throttled (cooling down)';
        saveConnectionsMeta(this.connections);
        this.persistState();
        this.stats.failoverCount += 1;
        this.addLog('warn', `Limit hit on ${conn.label}. Saved checkpoint & rotating immediately.`, undefined, conn.label);
        return;
      }

      saveConnectionsMeta(this.connections);

      for (const space of res.spaces) {
        if (
          this.abortRequested ||
          (this.config.maxItemsPerRun > 0 && this.stats.acceptedThisRun >= this.config.maxItemsPerRun)
        ) {
          break;
        }

        const key = `hf:${space.id.toLowerCase()}`;
        if (this.processedSet.has(key) || this.aliasToIdMap.has(key)) continue;

        this.processedSet.add(key);
        this.stats.inspectedThisRun += 1;

        const item = await extractHfSpaceAssets({
          space,
          fallbackCategory: task.category,
          scrapedVia: conn.label,
          token,
        });

        this.evaluateAndStoreItem(item, conn.label);
        await sleep(this.config.delayMs);
      }

      if (!this.abortRequested) {
        if (res.nextCursorUrl && this.checkpoint.hfPage < 20) {
          this.checkpoint.hfCursorUrl = res.nextCursorUrl;
          this.checkpoint.hfPage += 1;
        } else {
          this.checkpoint.hfQueryIndex = (this.checkpoint.hfQueryIndex + 1) % queue.length;
          this.checkpoint.hfPage = 1;
          this.checkpoint.hfCursorUrl = null;
        }
        this.persistState();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Hugging Face batch error';
      conn.lastError = msg;
      conn.status = 'rate_limited';
      conn.rateLimitResetAt = Date.now() + 20_000;
      this.stats.failoverCount += 1;
      saveConnectionsMeta(this.connections);
      this.persistState();
      this.addLog('warn', `Error on ${conn.label} (${msg}) — rotating immediately.`, undefined, conn.label);
    }
  }

  private evaluateAndStoreItem(item: CatalogItem, connLabel: string): void {
    // 1. Commercial / Marketplace License Gate
    if (!isLicenseAllowed(item.license, this.config)) {
      this.stats.skippedThisRun += 1;
      this.stats.licenseFilteredThisRun += 1;
      this.addLog(
        'info',
        `Filtered ${item.fullName} — license (${item.license ?? 'Unspecified'}) excluded by ${this.config.licenseMode} policy.`,
        item.fullName,
        connLabel,
      );
      this.persistState();
      this.notify();
      return;
    }

    // 2. Media & Description Gate
    const hasDescription = item.description.trim().length >= 16;
    const hasScreenshots = item.screenshots.length > 0;
    const hasLogo = Boolean(item.logoUrl);

    const meetsDescription = !this.config.requireDescription || hasDescription;
    const meetsScreenshots = !this.config.requireScreenshots || hasScreenshots;
    const meetsLogo = !this.config.requireLogo || hasLogo;

    if (!meetsDescription || !meetsScreenshots || !meetsLogo) {
      this.stats.skippedThisRun += 1;
      const missing: string[] = [];
      if (!meetsScreenshots) missing.push('screenshots');
      if (!meetsLogo) missing.push('logo');
      if (!meetsDescription) missing.push('description');
      this.addLog(
        'info',
        `Skipped ${item.fullName} — missing ${missing.join(', ')}.`,
        item.fullName,
        connLabel,
      );
      this.persistState();
      this.notify();
      return;
    }

    // 3. Cross-Platform & Same-Platform Deduplication + Smart Merge
    const { storedItem, added, merged } = this.upsertWithDedup(item);
    if (merged) {
      this.stats.mergedThisRun += 1;
      this.addLog(
        'success',
        `Merged ${item.fullName} into "${storedItem.fullName}" (${storedItem.sources.map((s) => s.platform).join(' + ')}).`,
        storedItem.fullName,
        connLabel,
      );
    } else if (added) {
      this.stats.acceptedThisRun += 1;
      const metricSummary =
        storedItem.source === 'huggingface'
          ? `${storedItem.likes.toLocaleString()} likes${storedItem.sdk ? ` · ${storedItem.sdk}` : ''}`
          : `${storedItem.stars.toLocaleString()} stars · ${storedItem.forks.toLocaleString()} forks`;
      this.addLog(
        'success',
        `Added ${storedItem.fullName} [${storedItem.category} · ${storedItem.license ?? 'No license'}] (${storedItem.screenshots.length} shot${storedItem.screenshots.length === 1 ? '' : 's'}, ${metricSummary}).`,
        storedItem.fullName,
        connLabel,
      );
    }

    this.persistState();
    this.notify();
  }

  private handleAllConnectionsExhausted(): void {
    this.persistState();
    this.activeConnectionId = null;

    const resetTimes = this.connections
      .filter((c) => c.enabled && c.rateLimitResetAt)
      .map((c) => c.rateLimitResetAt as number);
    const earliestReset = resetTimes.length > 0 ? Math.min(...resetTimes) : Date.now() + 30_000;
    const waitMs = Math.max(2000, earliestReset - Date.now() + 1000);

    if (this.config.autoResumeOnReset && !this.abortRequested) {
      this.runStatus = 'waiting_reset';
      this.stats.waitingUntil = Date.now() + waitMs;
      const waitSecs = Math.ceil(waitMs / 1000);
      this.addLog(
        'warn',
        `All enabled connections momentarily cooling down. Checkpoint saved — auto-resuming in ${waitSecs}s.`,
      );
      this.notify();

      this.resumeTimer = setTimeout(() => {
        this.resumeTimer = null;
        if (this.runStatus === 'waiting_reset') {
          this.refreshCooldowns();
          this.start();
        }
      }, waitMs);
    } else {
      this.runStatus = 'paused';
      this.stats.waitingUntil = null;
      this.addLog('warn', 'All enabled connections paused at checkpoint.');
      this.notify();
    }
  }
}

export const crawlerEngine = new CrawlerEngine();
