import * as cheerio from 'cheerio';
import type { CatalogItem, CrawlPreset, CrawlSortBy, MarketplaceCategory } from '../src/types/crawler.ts';
import { normalizeLicenseId } from './licenses-and-dedup.ts';

export const HF_CRAWL_PRESETS: CrawlPreset[] = [
  {
    id: 'hf-all-trending',
    source: 'huggingface',
    label: 'HF: All Trending & Top Liked',
    category: 'AI & Agents',
    description: 'Sweeps across all top-liked and trending Spaces across every category on Hugging Face.',
    queries: ['', 'sort:trending'],
  },
  {
    id: 'hf-image-video',
    source: 'huggingface',
    label: 'HF: Image & Video Generation',
    category: 'Image & Video',
    description: 'Text-to-image, Flux, Stable Diffusion, ComfyUI, video generation, and image editors.',
    queries: ['image generation', 'video generation', 'flux', 'image editing', 'upscale'],
  },
  {
    id: 'hf-llm-agents',
    source: 'huggingface',
    label: 'HF: LLMs, Chat & Agents',
    category: 'AI & Agents',
    description: 'Chatbots, coding agents, vibe-coding builders, RAG apps, and reasoning UIs.',
    queries: ['chat', 'agent', 'vibe', 'coding', 'deepseek', 'qwen'],
  },
  {
    id: 'hf-audio-music',
    source: 'huggingface',
    label: 'HF: Audio, Speech & Music',
    category: 'Audio & Music',
    description: 'Text-to-speech, voice cloning, ASR transcription, sound effects, and AI music.',
    queries: ['tts', 'speech', 'voice', 'music', 'audio'],
  },
  {
    id: 'hf-vision-3d',
    source: 'huggingface',
    label: 'HF: Vision, 3D & OCR',
    category: 'Design & 3D',
    description: '3D mesh generation, depth estimation, segmentation, OCR, and computer vision.',
    queries: ['3d', 'mesh', 'ocr', 'segmentation', 'depth'],
  },
  {
    id: 'hf-games-apps',
    source: 'huggingface',
    label: 'HF: Games, Web & Utilities',
    category: 'Games',
    description: 'Interactive web games, Streamlit dashboards, Docker apps, benchmarks, and leaderboards.',
    queries: ['game', 'streamlit', 'leaderboard', 'dashboard', 'demo'],
  },
];

interface HfSpaceApiRecord {
  id: string;
  author?: string;
  likes?: number;
  sdk?: string;
  subdomain?: string;
  tags?: string[];
  createdAt?: string;
  lastModified?: string;
  cardData?: {
    title?: string;
    emoji?: string;
    sdk?: string;
    license?: string;
    short_description?: string;
    thumbnail?: string;
    models?: string[];
    datasets?: string[];
    tags?: string[];
  };
  runtime?: {
    stage?: string;
    hardware?: { current?: string | null; requested?: string | null };
  };
  siblings?: Array<{ rfilename: string }>;
}

const USER_AGENT = 'RepoHarvester-MarketplaceCrawler/1.0 (+https://huggingface.co)';
const avatarCache = new Map<string, string>();

function isSafeHfUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function parseNextLinkHeader(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  const parts = linkHeader.split(',');
  for (const part of parts) {
    const match = /<([^>]+)>;\s*rel="next"/i.exec(part);
    if (match && isSafeHfUrl(match[1])) {
      return match[1];
    }
  }
  return null;
}

export async function searchHuggingFaceSpaces(params: {
  query: string;
  minLikes: number;
  sortBy?: CrawlSortBy;
  cursorUrl?: string | null;
  token?: string;
}): Promise<{
  spaces: HfSpaceApiRecord[];
  nextCursorUrl: string | null;
  isRateLimited: boolean;
  resetAt: number | null;
}> {
  let url: string;
  if (params.cursorUrl && isSafeHfUrl(params.cursorUrl)) {
    url = params.cursorUrl;
  } else {
    const isTrending = params.query === 'sort:trending' || params.sortBy === 'trending';
    const sort =
      isTrending
        ? 'trendingScore'
        : params.sortBy === 'updated'
          ? 'lastModified'
          : 'likes';
    const searchParam =
      params.query && params.query !== 'sort:trending'
        ? `&search=${encodeURIComponent(params.query)}`
        : '';
    url = `https://huggingface.co/api/spaces?sort=${sort}&direction=-1&limit=15&full=true${searchParam}`;
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  };
  if (params.token) {
    headers.Authorization = `Bearer ${params.token}`;
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(12000),
  });

  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after') ?? 20);
    return {
      spaces: [],
      nextCursorUrl: params.cursorUrl ?? null,
      isRateLimited: true,
      resetAt: Date.now() + Math.max(10, retryAfter) * 1000,
    };
  }

  if (!res.ok) {
    throw new Error(`Hugging Face Spaces API returned HTTP ${res.status}`);
  }

  const spaces = (await res.json()) as HfSpaceApiRecord[];
  const nextCursorUrl = parseNextLinkHeader(res.headers.get('link'));

  const filtered = spaces.filter((s) => (s.likes ?? 0) >= params.minLikes && Boolean(s.id));

  return {
    spaces: filtered,
    nextCursorUrl,
    isRateLimited: false,
    resetAt: null,
  };
}

async function fetchHfUserAvatar(author: string): Promise<string> {
  if (!author) return '';
  const cached = avatarCache.get(author);
  if (cached !== undefined) return cached;

  try {
    const res = await fetch(`https://huggingface.co/api/users/${encodeURIComponent(author)}/overview`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const data = (await res.json()) as { avatarUrl?: string };
      if (data.avatarUrl && isSafeHfUrl(data.avatarUrl)) {
        avatarCache.set(author, data.avatarUrl);
        return data.avatarUrl;
      }
    }
  } catch {
    // Ignore avatar lookup failure
  }
  avatarCache.set(author, '');
  return '';
}

async function fetchHfSpaceDetail(id: string, token?: string): Promise<HfSpaceApiRecord | null> {
  try {
    const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`https://huggingface.co/api/spaces/${id}`, {
      headers,
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    return (await res.json()) as HfSpaceApiRecord;
  } catch {
    return null;
  }
}

async function fetchHfSpaceReadme(id: string): Promise<string | null> {
  try {
    const res = await fetch(`https://huggingface.co/spaces/${id}/raw/main/README.md`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function verifyImage(url: string): Promise<boolean> {
  if (!isSafeHfUrl(url)) return false;
  try {
    const head = await fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    });
    if (head.ok) {
      const ct = (head.headers.get('content-type') ?? '').toLowerCase();
      return !ct || ct.startsWith('image/');
    }
    return false;
  } catch {
    return false;
  }
}

function resolveHfSpaceFileUrl(rawSrc: string, spaceId: string): string | null {
  let src = rawSrc.trim().replace(/^<|>$/g, '');
  if (!src || src.startsWith('data:') || src.startsWith('#')) return null;
  if (src.startsWith('//')) src = `https:${src}`;
  if (!/^https?:\/\//i.test(src)) {
    const cleaned = src.replace(/^\.\//, '').replace(/^\//, '');
    src = `https://huggingface.co/spaces/${spaceId}/resolve/main/${cleaned}`;
  }
  if (/shields\.io|badgen\.net|badge\./i.test(src)) return null;
  return isSafeHfUrl(src) ? src : null;
}

function classifyHfCategory(
  fallbackCategory: MarketplaceCategory,
  tags: string[],
  text: string,
): { category: MarketplaceCategory; vibeCodedSignal: boolean } {
  const hay = `${tags.join(' ')} ${text}`.toLowerCase();
  const vibeCodedSignal = /\b(vibe|deepsite|cursor|claude|bolt|lovable)\b/.test(hay);

  if (/\b(image[- ]?gen|text-to-image|video[- ]?gen|flux|diffusion|comfyui|inpaint|upscale)\b/.test(hay)) {
    return { category: 'Image & Video', vibeCodedSignal };
  }
  if (/\b(tts|speech|asr|voice|music|audio|whisper|bark|kokoro)\b/.test(hay)) {
    return { category: 'Audio & Music', vibeCodedSignal };
  }
  if (/\b(game|phaser|godot|unity|arcade|chess|puzzle)\b/.test(hay)) {
    return { category: 'Games', vibeCodedSignal };
  }
  if (/\b(3d|mesh|gaussian|nerf|depth|trellis|hunyuan3d)\b/.test(hay)) {
    return { category: 'Design & 3D', vibeCodedSignal };
  }
  if (vibeCodedSignal) {
    return { category: 'Vibe Coded', vibeCodedSignal: true };
  }
  if (/\b(leaderboard|benchmark|eval|analytics|dashboard|data)\b/.test(hay)) {
    return { category: 'Data & Analytics', vibeCodedSignal };
  }
  if (/\b(ocr|document|pdf|translate|summariz)\b/.test(hay)) {
    return { category: 'Productivity & Docs', vibeCodedSignal };
  }
  return { category: fallbackCategory || 'AI & Agents', vibeCodedSignal };
}

function stripFrontmatterAndClean(markdown: string): string {
  const withoutYaml = markdown.replace(/^---[\s\S]*?---\s*/m, '');
  const lines = withoutYaml
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('![') && !l.startsWith('<') && l.length > 24);
  return lines
    .slice(0, 2)
    .join(' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .trim()
    .slice(0, 280);
}

export async function extractHfSpaceAssets(params: {
  space: HfSpaceApiRecord;
  fallbackCategory: MarketplaceCategory;
  scrapedVia: string;
  token?: string;
}): Promise<CatalogItem> {
  const detail = (await fetchHfSpaceDetail(params.space.id, params.token)) ?? params.space;
  const [owner = '', repoName = detail.id] = detail.id.split('/');
  const author = detail.author || owner;

  const [readmeRaw, authorAvatar] = await Promise.all([
    fetchHfSpaceReadme(detail.id),
    fetchHfUserAvatar(author),
  ]);

  const card = detail.cardData ?? {};
  const title = (card.title || repoName || detail.id).trim();
  const shortDesc = (card.short_description || '').trim();
  const readmeExcerpt = readmeRaw ? stripFrontmatterAndClean(readmeRaw) : '';
  const description = shortDesc || readmeExcerpt || `${title} — interactive ${detail.sdk || card.sdk || 'AI'} Space on Hugging Face.`;

  const candidateImages: Array<{ url: string; isLogo: boolean }> = [];
  const seen = new Set<string>();
  const pushCandidate = (url: string | null, isLogo: boolean) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    candidateImages.push({ url, isLogo });
  };

  if (card.thumbnail) {
    pushCandidate(resolveHfSpaceFileUrl(card.thumbnail, detail.id), false);
  }

  // Check siblings for explicit screenshot/logo files
  for (const sib of detail.siblings ?? []) {
    const file = sib.rfilename;
    if (!/\.(png|jpe?g|webp|gif)$/i.test(file)) continue;
    const lower = file.toLowerCase();
    if (/(logo|icon|avatar)/.test(lower)) {
      pushCandidate(`https://huggingface.co/spaces/${detail.id}/resolve/main/${file}`, true);
    } else if (/(screenshot|preview|demo|banner|cover|thumb|app|ui)/.test(lower)) {
      pushCandidate(`https://huggingface.co/spaces/${detail.id}/resolve/main/${file}`, false);
    }
  }

  // Parse README images
  if (readmeRaw) {
    const cleanMd = readmeRaw.replace(/^---[\s\S]*?---\s*/m, '');
    const mdImgRegex = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let m: RegExpExecArray | null;
    while ((m = mdImgRegex.exec(cleanMd)) !== null) {
      const resolved = resolveHfSpaceFileUrl(m[2], detail.id);
      const isLogo = /\b(logo|icon|brand)\b/i.test(`${m[1]} ${m[2]}`);
      pushCandidate(resolved, isLogo);
    }
    const $md = cheerio.load(cleanMd);
    $md('img').each((_, el) => {
      const src = $md(el).attr('src') ?? '';
      const alt = $md(el).attr('alt') ?? '';
      const resolved = resolveHfSpaceFileUrl(src, detail.id);
      const isLogo = /\b(logo|icon|brand)\b/i.test(`${alt} ${src}`);
      pushCandidate(resolved, isLogo);
    });
  }

  // Hugging Face automatic social screenshot thumbnail for Spaces
  const hfSocialThumb = `https://cdn-thumbnails.huggingface.co/social-thumbnails/spaces/${detail.id}.png`;
  pushCandidate(hfSocialThumb, false);

  const toVerify = candidateImages.slice(0, 7);
  const verifiedFlags = await Promise.all(toVerify.map((c) => verifyImage(c.url)));
  const verified = toVerify.filter((_, idx) => verifiedFlags[idx]);

  const readmeLogo = verified.find((v) => v.isLogo);
  const logoUrl = readmeLogo?.url || authorAvatar || hfSocialThumb;
  const logoSource: 'readme_logo' | 'owner_avatar' = readmeLogo ? 'readme_logo' : 'owner_avatar';

  const screenshots = verified
    .filter((v) => !readmeLogo || v.url !== readmeLogo.url || verified.length === 1)
    .map((v) => v.url)
    .slice(0, 6);

  const allTags = Array.from(new Set([...(detail.tags ?? []), ...(card.tags ?? [])]));
  const { category, vibeCodedSignal } = classifyHfCategory(
    params.fallbackCategory,
    allTags,
    `${title} ${description} ${readmeExcerpt}`,
  );

  const sdk = detail.sdk || card.sdk || null;
  const liveAppUrl = detail.subdomain ? `https://${detail.subdomain}.hf.space` : null;
  const itemId = `hf:${detail.id.toLowerCase()}`;
  const htmlUrl = `https://huggingface.co/spaces/${detail.id}`;
  const likes = detail.likes ?? 0;
  const normalizedLicense = normalizeLicenseId(card.license);
  const scrapedAt = new Date().toISOString();

  return {
    id: itemId,
    source: 'huggingface',
    sources: [
      {
        platform: 'huggingface',
        id: itemId,
        fullName: detail.id,
        url: htmlUrl,
        stars: likes,
        likes,
        forks: 0,
        scrapedAt,
      },
    ],
    mergedAliases: [itemId],
    fullName: detail.id,
    name: title,
    owner: author,
    ownerAvatarUrl: authorAvatar || logoUrl,
    htmlUrl,
    homepageUrl: liveAppUrl,
    description,
    readmeExcerpt,
    category,
    topics: allTags.slice(0, 12),
    language: sdk ? `HF ${sdk}` : null,
    license: normalizedLicense,
    stars: likes,
    likes,
    forks: 0,
    watchers: 0,
    openIssues: 0,
    sizeKb: null,
    createdAt: detail.createdAt ?? null,
    updatedAt: detail.lastModified ?? new Date().toISOString(),
    defaultBranch: 'main',
    logoUrl,
    logoSource,
    screenshots,
    vibeCodedSignal,
    sdk,
    runtimeHardware: detail.runtime?.hardware?.current ?? detail.runtime?.hardware?.requested ?? null,
    runtimeStage: detail.runtime?.stage ?? null,
    emoji: card.emoji ?? null,
    models: Array.isArray(card.models) ? card.models.slice(0, 10) : [],
    datasets: Array.isArray(card.datasets) ? card.datasets.slice(0, 10) : [],
    scrapedAt,
    scrapedVia: params.scrapedVia,
  };
}
