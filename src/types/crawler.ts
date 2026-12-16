export type PlatformSource = 'github' | 'huggingface';

export type MarketplaceCategory =
  | 'Vibe Coded'
  | 'AI & Agents'
  | 'Image & Video'
  | 'Audio & Music'
  | 'Games'
  | 'Web & SaaS'
  | 'Mobile & Desktop'
  | 'DevTools & Code'
  | 'Data & Analytics'
  | 'Design & 3D'
  | 'Security & Privacy'
  | 'Self-Hosted & Cloud'
  | 'Science & Hardware'
  | 'Productivity & Docs';

export type CrawlSortBy = 'stars' | 'forks' | 'updated' | 'trending';

export type LicenseMode = 'marketplace_safe' | 'permissive_and_copyleft' | 'custom' | 'all';

export type ConnectionType =
  | 'pat'
  | 'unauthenticated_api'
  | 'direct_web'
  | 'github_trending'
  | 'hf_spaces_api';

export type ConnectionStatus = 'ready' | 'active' | 'rate_limited' | 'error' | 'disabled';

export interface ConnectionSlot {
  id: string;
  label: string;
  source: PlatformSource;
  type: ConnectionType;
  maskedToken?: string;
  status: ConnectionStatus;
  rateLimitRemaining: number | null;
  rateLimitLimit: number | null;
  searchRemaining: number | null;
  searchLimit: number | null;
  rateLimitResetAt: number | null;
  requestsMade: number;
  lastUsedAt: number | null;
  lastError: string | null;
  enabled: boolean;
  priority: number;
}

export interface CatalogSourceLink {
  platform: PlatformSource;
  id: string;
  fullName: string;
  url: string;
  stars: number;
  likes: number;
  forks: number;
  scrapedAt: string;
}

export interface CatalogItem {
  id: string;
  source: PlatformSource;
  sources: CatalogSourceLink[];
  mergedAliases: string[];
  fullName: string;
  name: string;
  owner: string;
  ownerAvatarUrl: string;
  htmlUrl: string;
  homepageUrl: string | null;
  description: string;
  readmeExcerpt: string;
  category: MarketplaceCategory;
  topics: string[];
  language: string | null;
  license: string | null;
  stars: number;
  likes: number;
  forks: number;
  watchers: number;
  openIssues: number;
  sizeKb: number | null;
  createdAt: string | null;
  updatedAt: string;
  defaultBranch: string;
  logoUrl: string;
  logoSource: 'readme_logo' | 'owner_avatar';
  screenshots: string[];
  vibeCodedSignal: boolean;
  // Hugging Face Space specific metadata
  sdk: string | null;
  runtimeHardware: string | null;
  runtimeStage: string | null;
  emoji: string | null;
  models: string[];
  datasets: string[];
  scrapedAt: string;
  scrapedVia: string;
}

export interface CrawlPreset {
  id: string;
  source: PlatformSource;
  label: string;
  category: MarketplaceCategory;
  queries: string[];
  description: string;
}

export interface CrawlConfig {
  scrapeAllCategories: boolean;
  enabledSources: PlatformSource[];
  selectedPresetIds: string[];
  customQuery: string;
  crawlSortBy: CrawlSortBy;
  minStars: number;
  licenseMode: LicenseMode;
  allowedLicenses: string[];
  allowUnspecifiedLicense: boolean;
  requireScreenshots: boolean;
  requireLogo: boolean;
  requireDescription: boolean;
  /** 0 = unlimited (no batch cap) */
  maxItemsPerRun: number;
  autoFailover: boolean;
  autoResumeOnReset: boolean;
  rotateSourcesEachBatch: boolean;
  webhookUrl: string;
  delayMs: number;
}

export interface CrawlCheckpoint {
  presetIndex: number;
  queryIndex: number;
  page: number;
  githubQueryIndex: number;
  githubPage: number;
  hfQueryIndex: number;
  hfPage: number;
  hfCursorUrl: string | null;
  nextSourceTurn: PlatformSource;
  processedFullNames: string[];
  lastQuery: string | null;
  savedAt: number;
}

export interface CrawlLogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
  repo?: string;
  connectionLabel?: string;
}

export type CrawlerRunStatus = 'idle' | 'running' | 'paused' | 'waiting_reset' | 'completed';

export interface CrawlerStatusSnapshot {
  runStatus: CrawlerRunStatus;
  activeConnectionId: string | null;
  activeConnectionLabel: string | null;
  config: CrawlConfig;
  checkpoint: CrawlCheckpoint;
  stats: {
    catalogCount: number;
    githubCount: number;
    huggingfaceCount: number;
    mergedCount: number;
    inspectedThisRun: number;
    acceptedThisRun: number;
    skippedThisRun: number;
    mergedThisRun: number;
    licenseFilteredThisRun: number;
    failoverCount: number;
    startedAt: number | null;
    waitingUntil: number | null;
  };
  logs: CrawlLogEntry[];
}
