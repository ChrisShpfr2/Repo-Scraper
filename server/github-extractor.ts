import * as cheerio from 'cheerio';
import type { CatalogItem, CrawlPreset, CrawlSortBy, MarketplaceCategory } from '../src/types/crawler.ts';
import { normalizeLicenseId } from './licenses-and-dedup.ts';

export const CRAWL_PRESETS: CrawlPreset[] = [
  {
    id: 'gh-vibe-coded',
    source: 'github',
    label: 'Vibe Coded & Indie Apps',
    category: 'Vibe Coded',
    description: 'AI-assisted apps, Cursor/Claude projects, indie micro-SaaS, and creative software.',
    queries: [
      'topic:vibe-coding',
      'vibe coded app',
      'built with cursor',
      'claude artifact app',
      'topic:indie-hacker',
    ],
  },
  {
    id: 'gh-ai-agents',
    source: 'github',
    label: 'AI, LLMs & Agents',
    category: 'AI & Agents',
    description: 'MCP servers, autonomous agents, local LLMs, Ollama UIs, and RAG frameworks.',
    queries: [
      'topic:mcp-server',
      'topic:ai-agent',
      'topic:llm',
      'topic:ollama',
      'topic:rag',
    ],
  },
  {
    id: 'gh-image-video',
    source: 'github',
    label: 'Image & Video AI',
    category: 'Image & Video',
    description: 'ComfyUI, Stable Diffusion, Flux, video generation, and media editing tools.',
    queries: [
      'topic:comfyui',
      'topic:stable-diffusion',
      'topic:video-editing',
      'topic:image-generation',
    ],
  },
  {
    id: 'gh-audio-music',
    source: 'github',
    label: 'Audio, Speech & Music',
    category: 'Audio & Music',
    description: 'Text-to-speech, voice cloning, DAWs, synthesizers, and music tools.',
    queries: [
      'topic:text-to-speech',
      'topic:audio',
      'topic:music-production',
      'topic:speech-recognition',
    ],
  },
  {
    id: 'gh-games',
    source: 'github',
    label: 'Games & Game Engines',
    category: 'Games',
    description: 'Open-source web games, Godot, Phaser, Three.js, Pygame, and indie engines.',
    queries: [
      'topic:game',
      'topic:indie-game',
      'topic:godot',
      'topic:phaser',
      'topic:game-engine',
    ],
  },
  {
    id: 'gh-web-saas',
    source: 'github',
    label: 'Web Apps & SaaS',
    category: 'Web & SaaS',
    description: 'Full-stack Next.js, React, Svelte, SaaS starters, storefronts, and portals.',
    queries: [
      'topic:saas',
      'topic:nextjs',
      'topic:ecommerce',
      'topic:cms',
      'topic:webapp',
    ],
  },
  {
    id: 'gh-mobile-desktop',
    source: 'github',
    label: 'Mobile & Desktop Apps',
    category: 'Mobile & Desktop',
    description: 'Tauri, Electron, Flutter, React Native, SwiftUI, and cross-platform native apps.',
    queries: [
      'topic:tauri',
      'topic:electron-app',
      'topic:flutter-app',
      'topic:desktop-app',
      'topic:react-native',
    ],
  },
  {
    id: 'gh-devtools',
    source: 'github',
    label: 'DevTools & Code',
    category: 'DevTools & Code',
    description: 'CLI tools, terminal UIs, code editors, Raycast/VS Code extensions, and SDKs.',
    queries: [
      'topic:developer-tools',
      'topic:cli',
      'topic:devtools',
      'topic:raycast-extension',
      'topic:vscode-extension',
    ],
  },
  {
    id: 'gh-data-analytics',
    source: 'github',
    label: 'Data, BI & Analytics',
    category: 'Data & Analytics',
    description: 'Dashboards, BI platforms, SQL clients, observability, and data visualization.',
    queries: [
      'topic:data-visualization',
      'topic:analytics',
      'topic:dashboard',
      'topic:monitoring',
      'topic:database-gui',
    ],
  },
  {
    id: 'gh-design-3d',
    source: 'github',
    label: 'Design, UI & 3D',
    category: 'Design & 3D',
    description: 'Design systems, UI component kits, Three.js 3D editors, whiteboards, and shaders.',
    queries: [
      'topic:design-system',
      'topic:ui-components',
      'topic:threejs',
      'topic:whiteboard',
    ],
  },
  {
    id: 'gh-security',
    source: 'github',
    label: 'Security & Privacy',
    category: 'Security & Privacy',
    description: 'Cybersecurity scanners, password managers, VPNs, auth tools, and privacy suites.',
    queries: [
      'topic:security',
      'topic:privacy',
      'topic:cybersecurity',
      'topic:password-manager',
    ],
  },
  {
    id: 'gh-self-hosted',
    source: 'github',
    label: 'Self-Hosted & Cloud',
    category: 'Self-Hosted & Cloud',
    description: 'Docker homelab stacks, automation workflows, Kubernetes UIs, and self-hosted tools.',
    queries: [
      'topic:self-hosted',
      'topic:homelab',
      'topic:docker',
      'topic:automation',
    ],
  },
  {
    id: 'gh-science-hw',
    source: 'github',
    label: 'Science, Robotics & IoT',
    category: 'Science & Hardware',
    description: 'Robotics, embedded firmware, IoT, bioinformatics, and scientific simulators.',
    queries: [
      'topic:robotics',
      'topic:iot',
      'topic:simulation',
      'topic:arduino',
    ],
  },
  {
    id: 'gh-productivity',
    source: 'github',
    label: 'Productivity & Docs',
    category: 'Productivity & Docs',
    description: 'Note-taking apps, knowledge bases, calendars, markdown editors, and task managers.',
    queries: [
      'topic:productivity',
      'topic:note-taking',
      'topic:knowledge-base',
      'topic:markdown-editor',
    ],
  },
];

export interface SearchRepoCandidate {
  fullName: string;
  name: string;
  owner: string;
  ownerAvatarUrl: string;
  htmlUrl: string;
  homepageUrl: string | null;
  description: string;
  topics: string[];
  language: string | null;
  license: string | null;
  stars: number;
  forks: number;
  watchers: number;
  openIssues: number;
  sizeKb: number | null;
  createdAt: string | null;
  updatedAt: string;
  defaultBranch: string;
}

export interface RateLimitInfo {
  remaining: number | null;
  limit: number | null;
  resetAt: number | null;
  isRateLimited: boolean;
}

export interface SearchResultPage {
  candidates: SearchRepoCandidate[];
  hasNextPage: boolean;
  rateLimit: RateLimitInfo;
}

const USER_AGENT = 'RepoHarvester-MarketplaceCrawler/1.0 (+https://github.com)';

const BADGE_HOST_PATTERNS = [
  'shields.io',
  'img.shields.io',
  'badgen.net',
  'badge.fury.io',
  'travis-ci.',
  'codecov.io',
  'coveralls.io',
  'david-dm.org',
  'snyk.io',
  'buymeacoffee.com',
  'ko-fi.com',
  'opencollective.com',
  'star-history.com',
  'api.star-history.com',
  'contrib.rocks',
  'komarev.com',
  'visitor-badge',
  'hits.seeyoufarm.com',
  'vercel.com/button',
  'netlify.com/img/deploy',
  'replit.com/badge',
  'codesandbox.io/static/img/play',
  'gitpod.io/button',
  'sonarcloud.io',
  'circleci.com',
  'codacy.com',
  'deepsource.io',
  'ossinsight.io',
  'repobeats.axiom.co',
  'github-readme-stats',
  'streak-stats',
  'skillicons.dev',
];

const BADGE_PATH_HINTS = [
  '/actions/workflows/',
  '/badge.svg',
  '/badge.png',
  'deploy-to-',
  'sponsor',
  'donate',
  'patreon',
  'discord.com/api/guilds',
  'vercel.svg',
  'sentry.svg',
  'crowdin.svg',
  'netlify.svg',
  'digitalocean.svg',
  'cloudflare.svg',
  'macstadium',
];

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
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

export function parseRateLimitHeaders(headers: Headers, status: number): RateLimitInfo {
  const remRaw = headers.get('x-ratelimit-remaining');
  const limRaw = headers.get('x-ratelimit-limit');
  const resetRaw = headers.get('x-ratelimit-reset');
  const retryAfterRaw = headers.get('retry-after');

  const remaining = remRaw !== null ? Number(remRaw) : null;
  const limit = limRaw !== null ? Number(limRaw) : null;
  let resetAt: number | null = resetRaw !== null ? Number(resetRaw) * 1000 : null;
  if (!resetAt && retryAfterRaw) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs > 0) {
      resetAt = Date.now() + secs * 1000;
    }
  }
  const isRateLimited =
    status === 429 ||
    (status === 403 && remaining === 0) ||
    (status === 403 && resetAt !== null);

  if (isRateLimited && !resetAt) {
    resetAt = Date.now() + 62_000;
  }

  return {
    remaining: Number.isFinite(remaining) ? remaining : null,
    limit: Number.isFinite(limit) ? limit : null,
    resetAt,
    isRateLimited,
  };
}

export async function inspectTokenRateLimit(token?: string): Promise<{
  ok: boolean;
  coreRemaining: number | null;
  coreLimit: number | null;
  coreResetAt: number | null;
  searchRemaining: number | null;
  searchLimit: number | null;
  searchResetAt: number | null;
  error?: string;
}> {
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': USER_AGENT,
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('https://api.github.com/rate_limit', {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        ok: false,
        coreRemaining: null,
        coreLimit: null,
        coreResetAt: null,
        searchRemaining: null,
        searchLimit: null,
        searchResetAt: null,
        error: `GitHub API returned HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      resources?: {
        core?: { remaining: number; limit: number; reset: number };
        search?: { remaining: number; limit: number; reset: number };
      };
    };
    return {
      ok: true,
      coreRemaining: data.resources?.core?.remaining ?? null,
      coreLimit: data.resources?.core?.limit ?? null,
      coreResetAt: data.resources?.core?.reset ? data.resources.core.reset * 1000 : null,
      searchRemaining: data.resources?.search?.remaining ?? null,
      searchLimit: data.resources?.search?.limit ?? null,
      searchResetAt: data.resources?.search?.reset ? data.resources.search.reset * 1000 : null,
    };
  } catch (err) {
    return {
      ok: false,
      coreRemaining: null,
      coreLimit: null,
      coreResetAt: null,
      searchRemaining: null,
      searchLimit: null,
      searchResetAt: null,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function searchRepositoriesViaApi(params: {
  query: string;
  minStars: number;
  page: number;
  sortBy?: CrawlSortBy;
  token?: string;
}): Promise<SearchResultPage> {
  const trimmed = params.query.trim();
  const hasStarsFilter = /\bstars:/i.test(trimmed);
  const q = hasStarsFilter
    ? `${trimmed} archived:false`
    : `${trimmed} stars:>=${Math.max(0, params.minStars)} archived:false`;
  const ghSort =
    params.sortBy === 'forks'
      ? 'forks'
      : params.sortBy === 'updated'
        ? 'updated'
        : params.sortBy === 'trending'
          ? 'help-wanted-issues'
          : 'stars';
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=${ghSort}&order=desc&per_page=25&page=${params.page}`;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': USER_AGENT,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (params.token) {
    headers.Authorization = `Bearer ${params.token}`;
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(12000),
  });
  const rateLimit = parseRateLimitHeaders(res.headers, res.status);

  if (rateLimit.isRateLimited) {
    return { candidates: [], hasNextPage: true, rateLimit };
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub Search API HTTP ${res.status}: ${text.slice(0, 140)}`);
  }

  const data = (await res.json()) as {
    items?: Array<{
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
    }>;
  };

  const items = data.items ?? [];
  const candidates: SearchRepoCandidate[] = items.map((item) => ({
    fullName: item.full_name,
    name: item.name,
    owner: item.owner?.login ?? item.full_name.split('/')[0],
    ownerAvatarUrl: item.owner?.avatar_url ?? `https://github.com/${item.full_name.split('/')[0]}.png?size=128`,
    htmlUrl: item.html_url,
    homepageUrl: item.homepage && isSafeExternalHttpUrl(item.homepage) ? item.homepage : null,
    description: (item.description ?? '').trim(),
    topics: Array.isArray(item.topics) ? item.topics : [],
    language: item.language ?? null,
    license:
      item.license?.spdx_id && item.license.spdx_id !== 'NOASSERTION'
        ? item.license.spdx_id
        : item.license?.name ?? null,
    stars: item.stargazers_count ?? 0,
    forks: item.forks_count ?? 0,
    watchers: item.watchers_count ?? item.stargazers_count ?? 0,
    openIssues: item.open_issues_count ?? 0,
    sizeKb: typeof item.size === 'number' ? item.size : null,
    createdAt: item.created_at ?? null,
    updatedAt: item.pushed_at ?? item.updated_at ?? new Date().toISOString(),
    defaultBranch: item.default_branch ?? 'main',
  }));

  const hasNextPage = items.length >= 25 && params.page < 40;
  return { candidates, hasNextPage, rateLimit };
}

function parseAbbreviatedCount(raw: string): number {
  const cleaned = raw.trim().toLowerCase().replace(/,/g, '');
  if (!cleaned) return 0;
  if (cleaned.endsWith('k')) {
    return Math.round(parseFloat(cleaned.slice(0, -1)) * 1000) || 0;
  }
  if (cleaned.endsWith('m')) {
    return Math.round(parseFloat(cleaned.slice(0, -1)) * 1_000_000) || 0;
  }
  return parseInt(cleaned, 10) || 0;
}

export async function searchRepositoriesViaDirectWeb(params: {
  query: string;
  minStars: number;
  page: number;
  sortBy?: CrawlSortBy;
}): Promise<SearchResultPage> {
  const trimmed = params.query.trim();
  const hasStarsFilter = /\bstars:/i.test(trimmed);
  const q = hasStarsFilter
    ? `${trimmed} archived:false`
    : `${trimmed} stars:>=${Math.max(0, params.minStars)} archived:false`;
  const webSort =
    params.sortBy === 'forks'
      ? 'forks'
      : params.sortBy === 'updated'
        ? 'updated'
        : 'stars';
  const targetUrl = `https://github.com/search?q=${encodeURIComponent(q)}&type=repositories&s=${webSort}&o=desc&p=${params.page}`;

  const res = await fetch(targetUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json, text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(14000),
  });

  if (res.status === 429) {
    return {
      candidates: [],
      hasNextPage: true,
      rateLimit: {
        remaining: 0,
        limit: null,
        resetAt: Date.now() + 30_000,
        isRateLimited: true,
      },
    };
  }

  if (!res.ok) {
    throw new Error(`Direct GitHub Web search returned HTTP ${res.status}`);
  }

  interface WebSearchPayload {
    payload?: {
      results?: WebSearchResultRow[];
      blackbirdSearchRoute?: {
        results?: WebSearchResultRow[];
      };
    };
  }

  interface WebSearchResultRow {
    hl_name?: string;
    hl_trunc_description?: string;
    language?: string | null;
    followers?: number;
    topics?: string[];
    repo?: {
      repository?: {
        name?: string;
        owner_login?: string;
        updated_at?: string;
      };
    };
  }

  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  const candidates: SearchRepoCandidate[] = [];
  const seen = new Set<string>();

  const pushRows = (rows: WebSearchResultRow[]) => {
    for (const r of rows) {
      const cleanName = (r.hl_name ?? '').replace(/<\/?em>/g, '').trim();
      const owner = r.repo?.repository?.owner_login ?? cleanName.split('/')[0];
      const name = r.repo?.repository?.name ?? cleanName.split('/')[1];
      if (!owner || !name) continue;
      const fullName = `${owner}/${name}`;
      if (seen.has(fullName)) continue;
      seen.add(fullName);

      const desc = (r.hl_trunc_description ?? '').replace(/<\/?em>/g, '').trim();
      const stars = r.followers ?? 0;
      if (stars < params.minStars) continue;

      candidates.push({
        fullName,
        name,
        owner,
        ownerAvatarUrl: `https://github.com/${owner}.png?size=128`,
        htmlUrl: `https://github.com/${fullName}`,
        homepageUrl: null,
        description: desc,
        topics: Array.isArray(r.topics) ? r.topics : [],
        language: r.language ?? null,
        license: null,
        stars,
        forks: 0,
        watchers: stars,
        openIssues: 0,
        sizeKb: null,
        createdAt: null,
        updatedAt: r.repo?.repository?.updated_at ?? new Date().toISOString(),
        defaultBranch: 'HEAD',
      });
    }
  };

  if (contentType.includes('application/json')) {
    try {
      const parsed = (await res.json()) as WebSearchPayload;
      const rows = parsed.payload?.blackbirdSearchRoute?.results ?? parsed.payload?.results ?? [];
      pushRows(rows);
    } catch {
      // Ignore JSON parse error
    }
  } else {
    const html = await res.text();
    const $ = cheerio.load(html);

    $('script[data-target="react-app.embeddedData"]').each((_, el) => {
      try {
        const parsed = JSON.parse($(el).text()) as WebSearchPayload;
        const rows = parsed.payload?.blackbirdSearchRoute?.results ?? parsed.payload?.results ?? [];
        if (rows.length > 0) {
          pushRows(rows);
        }
      } catch {
        // Try next embeddedData block
      }
    });

    if (candidates.length === 0) {
      $('a[href^="/"]').each((_, el) => {
        const href = $(el).attr('href') ?? '';
        const match = /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(href);
        if (!match) return;
        const owner = match[1];
        const name = match[2];
        if (
          ['features', 'enterprise', 'topics', 'collections', 'trending', 'sponsors', 'orgs', 'settings', 'login', 'signup', 'search'].includes(
            owner.toLowerCase(),
          )
        ) {
          return;
        }
        const fullName = `${owner}/${name}`;
        if (seen.has(fullName)) return;
        seen.add(fullName);
        candidates.push({
          fullName,
          name,
          owner,
          ownerAvatarUrl: `https://github.com/${owner}.png?size=128`,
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
        });
      });
    }
  }

  return {
    candidates: candidates.slice(0, 25),
    hasNextPage: candidates.length >= 6 && params.page < 50,
    rateLimit: { remaining: null, limit: null, resetAt: null, isRateLimited: false },
  };
}

const TRENDING_FEEDS = [
  'https://github.com/trending?since=daily',
  'https://github.com/trending?since=weekly',
  'https://github.com/trending?since=monthly',
  'https://github.com/trending/typescript?since=weekly',
  'https://github.com/trending/python?since=weekly',
  'https://github.com/trending/rust?since=weekly',
  'https://github.com/trending/javascript?since=weekly',
  'https://github.com/trending/go?since=weekly',
];

export async function searchRepositoriesViaTrending(params: {
  page: number;
  minStars: number;
}): Promise<SearchResultPage> {
  const feedUrl = TRENDING_FEEDS[(params.page - 1) % TRENDING_FEEDS.length];
  const res = await fetch(feedUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (res.status === 429) {
    return {
      candidates: [],
      hasNextPage: true,
      rateLimit: { remaining: 0, limit: null, resetAt: Date.now() + 30_000, isRateLimited: true },
    };
  }
  if (!res.ok) {
    throw new Error(`GitHub Trending returned HTTP ${res.status}`);
  }

  const html = await res.text();
  const $ = cheerio.load(html);
  const candidates: SearchRepoCandidate[] = [];
  const seen = new Set<string>();

  $('article.Box-row').each((_, el) => {
    const href = $(el).find('h2 a').attr('href') ?? '';
    const parts = href.replace(/^\//, '').split('/').filter(Boolean);
    if (parts.length < 2) return;
    const owner = parts[0];
    const name = parts[1];
    const fullName = `${owner}/${name}`;
    if (seen.has(fullName)) return;
    seen.add(fullName);

    const description = $(el).find('p').first().text().trim();
    const language = $(el).find('[itemprop="programmingLanguage"]').first().text().trim() || null;
    const starLink = $(el).find(`a[href="/${fullName}/stargazers"]`).first().text();
    const forkLink = $(el).find(`a[href="/${fullName}/forks"]`).first().text();
    const stars = parseAbbreviatedCount(starLink);
    const forks = parseAbbreviatedCount(forkLink);
    if (stars < params.minStars) return;

    candidates.push({
      fullName,
      name,
      owner,
      ownerAvatarUrl: `https://github.com/${owner}.png?size=128`,
      htmlUrl: `https://github.com/${fullName}`,
      homepageUrl: null,
      description,
      topics: [],
      language,
      license: null,
      stars,
      forks,
      watchers: stars,
      openIssues: 0,
      sizeKb: null,
      createdAt: null,
      updatedAt: new Date().toISOString(),
      defaultBranch: 'HEAD',
    });
  });

  return {
    candidates: candidates.slice(0, 15),
    hasNextPage: params.page < TRENDING_FEEDS.length,
    rateLimit: { remaining: null, limit: null, resetAt: null, isRateLimited: false },
  };
}

function isBadgeOrNoiseUrl(url: string, alt: string): boolean {
  const lower = url.toLowerCase();
  const altLower = alt.toLowerCase();
  if (lower.startsWith('data:')) return true;
  if (BADGE_HOST_PATTERNS.some((p) => lower.includes(p))) return true;
  if (BADGE_PATH_HINTS.some((p) => lower.includes(p))) return true;
  if (
    /\b(build|coverage|license|version|downloads|stars|forks|npm|pypi|crates|docker|discord|twitter|sponsor|donate)\b/.test(
      altLower,
    ) &&
    (lower.endsWith('.svg') || lower.includes('badge'))
  ) {
    return true;
  }
  return false;
}

function resolveGithubAssetUrl(rawSrc: string, owner: string, repo: string, branch: string): string | null {
  let src = rawSrc.trim().replace(/^<|>$/g, '');
  if (!src || src.startsWith('#') || src.startsWith('data:') || src.startsWith('mailto:')) {
    return null;
  }

  const blobMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i.exec(src);
  if (blobMatch) {
    const cleanPath = blobMatch[4].split('?')[0];
    src = `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}/${cleanPath}`;
  }

  const rawMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/([^/]+)\/(.+)$/i.exec(src);
  if (rawMatch) {
    const cleanPath = rawMatch[4].split('?')[0];
    src = `https://raw.githubusercontent.com/${rawMatch[1]}/${rawMatch[2]}/${rawMatch[3]}/${cleanPath}`;
  }

  if (src.startsWith('//')) {
    src = `https:${src}`;
  }

  if (!/^https?:\/\//i.test(src)) {
    const cleaned = src.replace(/^\.\//, '').replace(/^\//, '');
    src = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${cleaned}`;
  }

  if (!isSafeExternalHttpUrl(src)) {
    return null;
  }

  return src;
}

async function verifyImageUrl(url: string): Promise<boolean> {
  if (!isSafeExternalHttpUrl(url)) return false;
  try {
    const head = await fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    });
    if (head.ok) {
      const ct = (head.headers.get('content-type') ?? '').toLowerCase();
      if (!ct || ct.startsWith('image/') || ct.includes('octet-stream')) {
        return true;
      }
    }
    if (head.status === 405 || head.status === 403) {
      const partial = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT, Range: 'bytes=0-64' },
        redirect: 'follow',
        signal: AbortSignal.timeout(4500),
      });
      const ct = (partial.headers.get('content-type') ?? '').toLowerCase();
      return partial.ok && (ct.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(url));
    }
    return false;
  } catch {
    return false;
  }
}

function cleanMarkdownToExcerpt(markdown: string): string {
  const lines = markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      if (l.startsWith('#')) return false;
      if (l.startsWith('![')) return false;
      if (l.startsWith('[![')) return false;
      if (l.startsWith('<')) return false;
      if (l.startsWith('```')) return false;
      if (l.startsWith('---') || l.startsWith('===')) return false;
      return l.length > 35;
    });

  const best = lines.slice(0, 2).join(' ');
  return best
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

function classifyCategory(
  fallbackCategory: MarketplaceCategory,
  topics: string[],
  text: string,
): { category: MarketplaceCategory; vibeCodedSignal: boolean } {
  const hay = `${topics.join(' ')} ${text}`.toLowerCase();
  const vibeCodedSignal =
    /\b(vibe[- ]?cod(ed|ing)|cursor|claude[- ]?code|lovable|bolt\.new|v0\.dev|windsurf|ai[- ]built)\b/.test(hay);

  if (/\b(comfyui|stable[- ]?diffusion|flux|video[- ]?edit|image[- ]?gen|text-to-image|photoshop)\b/.test(hay)) {
    return { category: 'Image & Video', vibeCodedSignal };
  }
  if (/\b(text-to-speech|tts|audio|music|synthesizer|daw|speech[- ]?recog|whisper)\b/.test(hay)) {
    return { category: 'Audio & Music', vibeCodedSignal };
  }
  if (/\b(game|godot|phaser|pygame|roguelike|arcade|unity|unreal|html5-game|game-engine)\b/.test(hay)) {
    return { category: 'Games', vibeCodedSignal };
  }
  if (/\b(mcp|llm|ai[- ]?agent|ollama|rag|langchain|openai|anthropic|gemini|chatbot|artificial-intelligence)\b/.test(hay)) {
    return { category: 'AI & Agents', vibeCodedSignal };
  }
  if (vibeCodedSignal || /\b(indie-hacker|micro-saas)\b/.test(hay)) {
    return { category: 'Vibe Coded', vibeCodedSignal: true };
  }
  if (/\b(security|privacy|cybersecurity|pentest|vpn|password-manager|encryption)\b/.test(hay)) {
    return { category: 'Security & Privacy', vibeCodedSignal };
  }
  if (/\b(self-hosted|homelab|docker|kubernetes|devops|terraform)\b/.test(hay)) {
    return { category: 'Self-Hosted & Cloud', vibeCodedSignal };
  }
  if (/\b(data-visualization|analytics|bi|monitoring|observability|spreadsheet|database-gui)\b/.test(hay)) {
    return { category: 'Data & Analytics', vibeCodedSignal };
  }
  if (/\b(design-system|ui-kit|ui-components|threejs|three\.?js|whiteboard|3d|shader|canvas)\b/.test(hay)) {
    return { category: 'Design & 3D', vibeCodedSignal };
  }
  if (/\b(tauri|electron|flutter|react-native|swiftui|android|ios|desktop-app|mobile-app)\b/.test(hay)) {
    return { category: 'Mobile & Desktop', vibeCodedSignal };
  }
  if (/\b(cli|devtools|developer-tools|raycast|vscode|linter|sdk|terminal|debugger)\b/.test(hay)) {
    return { category: 'DevTools & Code', vibeCodedSignal };
  }
  if (/\b(robotics|iot|arduino|raspberry-pi|bioinformatics|science|simulation)\b/.test(hay)) {
    return { category: 'Science & Hardware', vibeCodedSignal };
  }
  if (/\b(note-taking|knowledge-base|markdown-editor|productivity|calendar|todo)\b/.test(hay)) {
    return { category: 'Productivity & Docs', vibeCodedSignal };
  }
  if (/\b(saas|nextjs|ecommerce|cms|webapp)\b/.test(hay)) {
    return { category: 'Web & SaaS', vibeCodedSignal };
  }
  return { category: fallbackCategory, vibeCodedSignal };
}

async function fetchRepoPageHtmlMetadata(fullName: string): Promise<{
  description?: string;
  stars?: number;
  forks?: number;
  watchers?: number;
  openIssues?: number;
  language?: string | null;
  license?: string | null;
  topics?: string[];
  homepageUrl?: string | null;
  ogImage?: string | null;
  readmeHtml?: string;
}> {
  try {
    const res = await fetch(`https://github.com/${fullName}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return {};
    const html = await res.text();
    const $ = cheerio.load(html);

    const ogImage = $('meta[property="og:image"]').attr('content') ?? null;
    const ogDesc = $('meta[property="og:description"]').attr('content') ?? '';
    const aboutDesc = $('p.f4.my-3').first().text().trim();
    const description = aboutDesc || ogDesc.replace(/\s*-\s*[^-]+$/, '').trim();

    const starsText = $('#repo-stars-counter-star').attr('title') || $('#repo-stars-counter-star').text();
    const forksText = $('#repo-network-counter').attr('title') || $('#repo-network-counter').text();
    const issuesText = $('#issues-repo-tab-count').attr('title') || $('#issues-repo-tab-count').text();
    const watchText = $('a[href$="/watchers"] strong').first().text();

    const stars = parseAbbreviatedCount(starsText || '0');
    const forks = parseAbbreviatedCount(forksText || '0');
    const openIssues = parseAbbreviatedCount(issuesText || '0');
    const watchers = parseAbbreviatedCount(watchText || '0');

    const topics = $('a.topic-tag')
      .map((_, el) => $(el).text().trim())
      .get()
      .filter(Boolean);

    const homepageAnchor = $('div.my-3 a[role="link"][href^="http"]').first().attr('href') ?? null;
    const homepageUrl = homepageAnchor && isSafeExternalHttpUrl(homepageAnchor) ? homepageAnchor : null;

    const lawLicense = $('svg.octicon-law').closest('a').first().text().trim();
    const rawLicenseText =
      lawLicense ||
      $('a[href$="/LICENSE"], a[href*="/blob/"][href*="LICENSE"]').first().text().trim() ||
      null;
    const licenseText =
      rawLicenseText && !/^license(\.md|\.txt)?$/i.test(rawLicenseText) ? rawLicenseText : null;
    const language = $('span.color-fg-default.text-bold.mr-1').first().text().trim() || null;
    const readmeHtml = $('article.markdown-body').first().html() ?? undefined;

    return {
      description: description || undefined,
      stars: stars > 0 ? stars : undefined,
      forks: forks > 0 ? forks : undefined,
      watchers: watchers > 0 ? watchers : undefined,
      openIssues: openIssues > 0 ? openIssues : undefined,
      language,
      license: licenseText,
      topics,
      homepageUrl,
      ogImage,
      readmeHtml,
    };
  } catch {
    return {};
  }
}

async function fetchRawReadme(owner: string, repo: string, branch: string): Promise<string | null> {
  const candidates = Array.from(new Set([branch, 'HEAD', 'main', 'master']));
  const filenames = ['README.md', 'readme.md', 'Readme.md'];
  for (const b of candidates) {
    for (const file of filenames) {
      const url = `https://raw.githubusercontent.com/${owner}/${repo}/${b}/${file}`;
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) {
          const text = await res.text();
          if (text.trim().length > 20) {
            return text;
          }
        }
      } catch {
        // Try next branch/filename
      }
    }
  }
  return null;
}

export async function extractRepositoryAssets(params: {
  candidate: SearchRepoCandidate;
  fallbackCategory: MarketplaceCategory;
  scrapedVia: string;
  enrichFromHtml?: boolean;
}): Promise<CatalogItem> {
  const { candidate } = params;
  const branch = candidate.defaultBranch || 'HEAD';

  let description = candidate.description;
  let stars = candidate.stars;
  let forks = candidate.forks;
  let watchers = candidate.watchers;
  let openIssues = candidate.openIssues;
  let language = candidate.language;
  let license = candidate.license;
  let topics = candidate.topics;
  let homepageUrl = candidate.homepageUrl;

  const rawReadme = await fetchRawReadme(candidate.owner, candidate.name, branch);
  let htmlMeta: Awaited<ReturnType<typeof fetchRepoPageHtmlMetadata>> = {};

  if (params.enrichFromHtml || !rawReadme || !description || stars === 0 || forks === 0) {
    htmlMeta = await fetchRepoPageHtmlMetadata(candidate.fullName);
    if (!description && htmlMeta.description) description = htmlMeta.description;
    if (stars === 0 && htmlMeta.stars) stars = htmlMeta.stars;
    if (forks === 0 && htmlMeta.forks) forks = htmlMeta.forks;
    if (watchers === 0 && htmlMeta.watchers) watchers = htmlMeta.watchers;
    if (openIssues === 0 && htmlMeta.openIssues) openIssues = htmlMeta.openIssues;
    if (!language && htmlMeta.language) language = htmlMeta.language;
    if (!license && htmlMeta.license) license = htmlMeta.license;
    if (topics.length === 0 && htmlMeta.topics?.length) topics = htmlMeta.topics;
    if (!homepageUrl && htmlMeta.homepageUrl) homepageUrl = htmlMeta.homepageUrl;
  }

  interface CandidateImg {
    url: string;
    alt: string;
    isLikelyLogo: boolean;
    width: number | null;
  }

  const parsedImages: CandidateImg[] = [];
  const seenImg = new Set<string>();

  const pushImg = (rawSrc: string, alt: string, widthAttr?: string | null, indexOrder = 0) => {
    const resolved = resolveGithubAssetUrl(rawSrc, candidate.owner, candidate.name, branch);
    if (!resolved || seenImg.has(resolved)) return;
    if (isBadgeOrNoiseUrl(resolved, alt)) return;

    const width = widthAttr ? parseInt(widthAttr, 10) : null;
    if (width !== null && Number.isFinite(width) && width > 0 && width < 32) return;

    seenImg.add(resolved);
    const hintStr = `${resolved} ${alt}`.toLowerCase();
    const isLikelyLogo =
      /\b(logo|icon|brand|mascot|emblem|wordmark|appicon|favicon)\b/.test(hintStr) ||
      (indexOrder === 0 && width !== null && width >= 36 && width <= 260);

    parsedImages.push({ url: resolved, alt, isLikelyLogo, width });
  };

  if (rawReadme) {
    const mdImgRegex = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = mdImgRegex.exec(rawReadme)) !== null) {
      pushImg(m[2], m[1] ?? '', null, idx++);
    }
    const $md = cheerio.load(rawReadme);
    $md('img').each((_, el) => {
      const src = $md(el).attr('src') ?? '';
      const alt = $md(el).attr('alt') ?? '';
      const width = $md(el).attr('width') ?? null;
      pushImg(src, alt, width, idx++);
    });
  } else if (htmlMeta.readmeHtml) {
    const $readme = cheerio.load(htmlMeta.readmeHtml);
    let idx = 0;
    $readme('img').each((_, el) => {
      const src = $readme(el).attr('data-canonical-src') || $readme(el).attr('src') || '';
      const alt = $readme(el).attr('alt') ?? '';
      const width = $readme(el).attr('width') ?? null;
      pushImg(src, alt, width, idx++);
    });
  }

  if (
    htmlMeta.ogImage &&
    htmlMeta.ogImage.includes('repository-images.githubusercontent.com') &&
    !seenImg.has(htmlMeta.ogImage)
  ) {
    parsedImages.push({
      url: htmlMeta.ogImage,
      alt: `${candidate.name} preview`,
      isLikelyLogo: false,
      width: 1200,
    });
  }

  const toVerify = parsedImages.slice(0, 8);
  const verifiedFlags = await Promise.all(toVerify.map((img) => verifyImageUrl(img.url)));
  const verifiedImages = toVerify.filter((_, i) => verifiedFlags[i]);

  let logoUrl = candidate.ownerAvatarUrl;
  let logoSource: 'readme_logo' | 'owner_avatar' = 'owner_avatar';
  const readmeLogo = verifiedImages.find((img) => img.isLikelyLogo);
  if (readmeLogo) {
    logoUrl = readmeLogo.url;
    logoSource = 'readme_logo';
  }

  const screenshots = verifiedImages
    .filter((img) => {
      if (readmeLogo && img.url === readmeLogo.url && verifiedImages.length > 1) {
        return false;
      }
      if (img.url.toLowerCase().endsWith('.svg') && img.isLikelyLogo) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aIsSvg = a.url.toLowerCase().split('?')[0].endsWith('.svg') ? 1 : 0;
      const bIsSvg = b.url.toLowerCase().split('?')[0].endsWith('.svg') ? 1 : 0;
      return aIsSvg - bIsSvg;
    })
    .map((img) => img.url)
    .slice(0, 6);

  const readmeExcerpt = rawReadme ? cleanMarkdownToExcerpt(rawReadme) : '';
  const finalDescription = description || readmeExcerpt;
  const { category, vibeCodedSignal } = classifyCategory(
    params.fallbackCategory,
    topics,
    `${candidate.name} ${finalDescription} ${readmeExcerpt}`,
  );

  const itemId = `gh:${candidate.fullName.toLowerCase()}`;
  const normalizedLicense = normalizeLicenseId(license);
  const scrapedAt = new Date().toISOString();

  return {
    id: itemId,
    source: 'github',
    sources: [
      {
        platform: 'github',
        id: itemId,
        fullName: candidate.fullName,
        url: candidate.htmlUrl,
        stars,
        likes: stars,
        forks,
        scrapedAt,
      },
    ],
    mergedAliases: [itemId],
    fullName: candidate.fullName,
    name: candidate.name,
    owner: candidate.owner,
    ownerAvatarUrl: candidate.ownerAvatarUrl,
    htmlUrl: candidate.htmlUrl,
    homepageUrl,
    description: finalDescription,
    readmeExcerpt,
    category,
    topics: topics.slice(0, 12),
    language,
    license: normalizedLicense,
    stars,
    likes: stars,
    forks,
    watchers,
    openIssues,
    sizeKb: candidate.sizeKb,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt,
    defaultBranch: branch,
    logoUrl,
    logoSource,
    screenshots,
    vibeCodedSignal,
    sdk: null,
    runtimeHardware: null,
    runtimeStage: null,
    emoji: null,
    models: [],
    datasets: [],
    scrapedAt,
    scrapedVia: params.scrapedVia,
  };
}
