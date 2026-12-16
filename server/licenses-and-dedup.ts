import type { CatalogItem, CatalogSourceLink, CrawlConfig } from '../src/types/crawler.ts';

export const MARKETPLACE_SAFE_LICENSES = [
  'MIT',
  'Apache-2.0',
  'BSD-3-Clause',
  'BSD-2-Clause',
  'ISC',
  'MPL-2.0',
  'Unlicense',
  'CC0-1.0',
  '0BSD',
  'Artistic-2.0',
  'BlueOak-1.0.0',
  'Zlib',
  'MIT-0',
] as const;

export const COPYLEFT_LICENSES = [
  'GPL-3.0',
  'GPL-2.0',
  'LGPL-3.0',
  'LGPL-2.1',
  'AGPL-3.0',
] as const;

export const ALL_KNOWN_LICENSES = [
  ...MARKETPLACE_SAFE_LICENSES,
  ...COPYLEFT_LICENSES,
  'CC-BY-4.0',
  'CC-BY-NC-4.0',
  'BSL-1.0',
  'Elastic-2.0',
] as const;

export function normalizeLicenseId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!cleaned || /^noassertion$/i.test(cleaned) || /^none$/i.test(cleaned)) {
    return null;
  }
  const lower = cleaned
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/-license$/i, '');

  if (lower === 'mit') return 'MIT';
  if (lower === 'mit-0' || lower === 'mit0') return 'MIT-0';
  if (lower.includes('apache-2.0') || lower.includes('apache-2') || lower === 'apache2') {
    return 'Apache-2.0';
  }
  if (lower.includes('bsd-3') || lower === 'new-bsd') return 'BSD-3-Clause';
  if (lower.includes('bsd-2') || lower === 'simplified-bsd') return 'BSD-2-Clause';
  if (lower === '0bsd') return '0BSD';
  if (lower === 'isc') return 'ISC';
  if (lower.includes('mpl-2') || lower === 'mozilla-public-license-2.0') return 'MPL-2.0';
  if (lower === 'unlicense' || lower === 'the-unlicense') return 'Unlicense';
  if (lower === 'cc0-1.0' || lower === 'cc0') return 'CC0-1.0';
  if (lower === 'zlib') return 'Zlib';
  if (lower.includes('artistic-2')) return 'Artistic-2.0';
  if (lower.includes('blueoak')) return 'BlueOak-1.0.0';
  if (lower.includes('agpl-3') || lower === 'agplv3') return 'AGPL-3.0';
  if (lower.includes('lgpl-3')) return 'LGPL-3.0';
  if (lower.includes('lgpl-2')) return 'LGPL-2.1';
  if (lower.includes('gpl-3') || lower === 'gplv3') return 'GPL-3.0';
  if (lower.includes('gpl-2') || lower === 'gplv2') return 'GPL-2.0';
  if (lower === 'cc-by-4.0') return 'CC-BY-4.0';
  if (lower === 'cc-by-nc-4.0' || lower.includes('cc-by-nc')) return 'CC-BY-NC-4.0';
  if (lower.includes('bsl-1.0')) return 'BSL-1.0';
  if (lower.includes('elastic-2')) return 'Elastic-2.0';

  return cleaned;
}

export function isLicenseAllowed(
  rawLicense: string | null | undefined,
  config: Pick<CrawlConfig, 'licenseMode' | 'allowedLicenses' | 'allowUnspecifiedLicense'>,
): boolean {
  if (config.licenseMode === 'all') {
    return true;
  }

  const normalized = normalizeLicenseId(rawLicense);
  if (!normalized) {
    return config.allowUnspecifiedLicense;
  }

  if (config.licenseMode === 'marketplace_safe') {
    return (MARKETPLACE_SAFE_LICENSES as readonly string[]).includes(normalized);
  }

  if (config.licenseMode === 'permissive_and_copyleft') {
    return (
      (MARKETPLACE_SAFE_LICENSES as readonly string[]).includes(normalized) ||
      (COPYLEFT_LICENSES as readonly string[]).includes(normalized)
    );
  }

  if (config.licenseMode === 'custom') {
    return config.allowedLicenses.includes(normalized);
  }

  return true;
}

function normalizeSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeHomepage(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    // Ignore bare platform URLs that don't distinguish projects unless full path is present
    if ((host === 'github.com' || host === 'huggingface.co') && path.split('/').filter(Boolean).length < 2) {
      return null;
    }
    return `${host}${path}`.toLowerCase();
  } catch {
    return null;
  }
}

function extractReferencedIds(item: CatalogItem): Set<string> {
  const refs = new Set<string>();
  const hay = `${item.homepageUrl ?? ''} ${item.description} ${item.readmeExcerpt} ${item.htmlUrl}`;

  const ghMatches = hay.matchAll(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gi);
  for (const m of ghMatches) {
    const slug = m[1].replace(/\.git$/i, '').toLowerCase();
    refs.add(`gh:${slug}`);
  }

  const hfMatches = hay.matchAll(/huggingface\.co\/spaces\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/gi);
  for (const m of hfMatches) {
    refs.add(`hf:${m[1].toLowerCase()}`);
  }

  return refs;
}

function wordTokens(text: string): Set<string> {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'you', 'app', 'open', 'source',
    'using', 'built', 'tool', 'into', 'based', 'space', 'repo', 'github', 'hugging', 'face',
  ]);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function buildInitialSources(item: CatalogItem): CatalogSourceLink[] {
  if (Array.isArray(item.sources) && item.sources.length > 0) {
    return item.sources;
  }
  return [
    {
      platform: item.source,
      id: item.id,
      fullName: item.fullName,
      url: item.htmlUrl,
      stars: item.stars,
      likes: item.likes,
      forks: item.forks,
      scrapedAt: item.scrapedAt,
    },
  ];
}

export function findDuplicateMatch(
  incoming: CatalogItem,
  existingItems: CatalogItem[],
): CatalogItem | null {
  const incomingSlug = normalizeSlug(incoming.name);
  const incomingRepoSlug = normalizeSlug(incoming.fullName.split('/')[1] ?? incoming.name);
  const incomingHome = normalizeHomepage(incoming.homepageUrl);
  const incomingRefs = extractReferencedIds(incoming);
  const incomingWords = wordTokens(`${incoming.description} ${incoming.topics.join(' ')}`);

  for (const existing of existingItems) {
    if (existing.id === incoming.id || existing.mergedAliases?.includes(incoming.id)) {
      return existing;
    }

    // 1. Cross-link references (e.g. GitHub README links to HF Space or vice versa)
    const existingRefs = extractReferencedIds(existing);
    if (incomingRefs.has(existing.id) || existingRefs.has(incoming.id)) {
      return existing;
    }

    // 2. Shared non-generic homepage URL
    const existingHome = normalizeHomepage(existing.homepageUrl);
    if (incomingHome && existingHome && incomingHome === existingHome) {
      return existing;
    }

    // 3. Same project name / slug across platforms or mirrors/forks
    const existingSlug = normalizeSlug(existing.name);
    const existingRepoSlug = normalizeSlug(existing.fullName.split('/')[1] ?? existing.name);
    const nameMatches =
      (incomingSlug.length >= 4 && incomingSlug === existingSlug) ||
      (incomingRepoSlug.length >= 4 && incomingRepoSlug === existingRepoSlug);

    if (nameMatches) {
      if (existing.owner.toLowerCase() === incoming.owner.toLowerCase()) {
        return existing;
      }
      const existingWords = wordTokens(`${existing.description} ${existing.topics.join(' ')}`);
      const sim = jaccardSimilarity(incomingWords, existingWords);
      if (sim >= 0.42) {
        return existing;
      }
    }
  }

  return null;
}

export function mergeCatalogItems(existing: CatalogItem, incoming: CatalogItem): CatalogItem {
  const existingSources = buildInitialSources(existing);
  const incomingSources = buildInitialSources(incoming);

  const sourceMap = new Map<string, CatalogSourceLink>();
  for (const s of [...existingSources, ...incomingSources]) {
    sourceMap.set(s.id, s);
  }
  const mergedSources = Array.from(sourceMap.values());

  const mergedAliases = Array.from(
    new Set([
      ...(existing.mergedAliases ?? []),
      ...(incoming.mergedAliases ?? []),
      existing.id,
      incoming.id,
    ]),
  );

  // Merge screenshots uniquely, keeping raster shots ahead of SVGs
  const allShots = Array.from(
    new Set([...(existing.screenshots ?? []), ...(incoming.screenshots ?? [])]),
  ).sort((a, b) => {
    const aSvg = a.toLowerCase().split('?')[0].endsWith('.svg') ? 1 : 0;
    const bSvg = b.toLowerCase().split('?')[0].endsWith('.svg') ? 1 : 0;
    return aSvg - bSvg;
  });

  const useIncomingLogo =
    existing.logoSource !== 'readme_logo' && incoming.logoSource === 'readme_logo';

  const existingDesc = existing.description ?? '';
  const incomingDesc = incoming.description ?? '';
  const bestDescription =
    incomingDesc.length > existingDesc.length ? incomingDesc : existingDesc;

  const existingExcerpt = existing.readmeExcerpt ?? '';
  const incomingExcerpt = incoming.readmeExcerpt ?? '';
  const bestExcerpt =
    incomingExcerpt.length > existingExcerpt.length ? incomingExcerpt : existingExcerpt;

  // Prefer GitHub homepageUrl if custom domain, or preserve non-null live app URL
  const homepageUrl =
    existing.homepageUrl && !existing.homepageUrl.includes('.hf.space')
      ? existing.homepageUrl
      : incoming.homepageUrl && !incoming.homepageUrl.includes('.hf.space')
        ? incoming.homepageUrl
        : existing.homepageUrl || incoming.homepageUrl;

  const normalizedLicense =
    normalizeLicenseId(existing.license) || normalizeLicenseId(incoming.license);

  // If GitHub repo + HF Space merged, keep GitHub as primary source icon/slug if it has higher stars, or preserve existing primary
  const primaryIsGitHub =
    existing.source === 'github' || incoming.source !== 'github';

  return {
    ...existing,
    source: primaryIsGitHub ? existing.source : incoming.source,
    sources: mergedSources,
    mergedAliases,
    homepageUrl,
    description: bestDescription,
    readmeExcerpt: bestExcerpt,
    topics: Array.from(new Set([...(existing.topics ?? []), ...(incoming.topics ?? [])])).slice(0, 16),
    language: existing.language || incoming.language,
    license: normalizedLicense,
    stars: Math.max(existing.stars ?? 0, incoming.stars ?? 0),
    likes: Math.max(existing.likes ?? 0, incoming.likes ?? 0),
    forks: Math.max(existing.forks ?? 0, incoming.forks ?? 0),
    watchers: Math.max(existing.watchers ?? 0, incoming.watchers ?? 0),
    openIssues: Math.max(existing.openIssues ?? 0, incoming.openIssues ?? 0),
    sizeKb: existing.sizeKb ?? incoming.sizeKb,
    createdAt: existing.createdAt || incoming.createdAt,
    updatedAt:
      new Date(incoming.updatedAt).getTime() > new Date(existing.updatedAt).getTime()
        ? incoming.updatedAt
        : existing.updatedAt,
    logoUrl: useIncomingLogo ? incoming.logoUrl : existing.logoUrl,
    logoSource: useIncomingLogo ? incoming.logoSource : existing.logoSource,
    screenshots: allShots.slice(0, 8),
    vibeCodedSignal: existing.vibeCodedSignal || incoming.vibeCodedSignal,
    sdk: existing.sdk || incoming.sdk,
    runtimeHardware: existing.runtimeHardware || incoming.runtimeHardware,
    runtimeStage: existing.runtimeStage || incoming.runtimeStage,
    emoji: existing.emoji || incoming.emoji,
    models: Array.from(new Set([...(existing.models ?? []), ...(incoming.models ?? [])])).slice(0, 12),
    datasets: Array.from(new Set([...(existing.datasets ?? []), ...(incoming.datasets ?? [])])).slice(0, 12),
    scrapedAt: new Date().toISOString(),
    scrapedVia: Array.from(
      new Set([existing.scrapedVia, incoming.scrapedVia].filter(Boolean)),
    ).join(' + '),
  };
}

export function deduplicateCatalogList(items: CatalogItem[]): {
  items: CatalogItem[];
  mergedCount: number;
} {
  const result: CatalogItem[] = [];
  let mergedCount = 0;

  for (const rawItem of items) {
    const item: CatalogItem = {
      ...rawItem,
      license: normalizeLicenseId(rawItem.license),
      sources: buildInitialSources(rawItem),
      mergedAliases: Array.isArray(rawItem.mergedAliases) ? rawItem.mergedAliases : [rawItem.id],
    };

    const match = findDuplicateMatch(item, result);
    if (match) {
      const idx = result.findIndex((r) => r.id === match.id);
      if (idx >= 0) {
        result[idx] = mergeCatalogItems(result[idx], item);
        mergedCount += 1;
      }
    } else {
      result.push(item);
    }
  }

  return { items: result, mergedCount };
}
