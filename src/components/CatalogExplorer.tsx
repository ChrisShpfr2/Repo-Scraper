import React, { useMemo, useState } from 'react';
import {
  Search,
  LayoutGrid,
  Table as TableIcon,
  ExternalLink,
  Trash2,
  X,
  Globe,
  Play,
  GitMerge,
} from 'lucide-react';
import type { CatalogItem, PlatformSource } from '../types/crawler.ts';
import { SafeLogo, SafeScreenshot } from './SafeImage.tsx';

interface CatalogExplorerProps {
  items: CatalogItem[];
  selectedItem: CatalogItem | null;
  marketplaceSafeLicenses: string[];
  onSelectItem: (item: CatalogItem | null) => void;
  onDeleteItem: (id: string) => Promise<void>;
  onDeduplicate: () => Promise<{ mergedCount: number; total: number }>;
  onStartScrape: () => void;
}

export const CatalogExplorer: React.FC<CatalogExplorerProps> = ({
  items,
  selectedItem,
  marketplaceSafeLicenses,
  onSelectItem,
  onDeleteItem,
  onDeduplicate,
  onStartScrape,
}) => {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | PlatformSource | 'merged'>('all');
  const [licenseFilter, setLicenseFilter] = useState<string>('all');
  const [category, setCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'stars' | 'forks' | 'screenshots'>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [activeShotIndex, setActiveShotIndex] = useState(0);
  const [dedupMessage, setDedupMessage] = useState<string | null>(null);

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const availableLicenses = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.license) set.add(item.license);
    }
    return Array.from(set).sort();
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = items.filter((item) => {
      if (sourceFilter === 'github') {
        const hasGh = item.source === 'github' || item.sources.some((s) => s.platform === 'github');
        if (!hasGh) return false;
      } else if (sourceFilter === 'huggingface') {
        const hasHf =
          item.source === 'huggingface' || item.sources.some((s) => s.platform === 'huggingface');
        if (!hasHf) return false;
      } else if (sourceFilter === 'merged') {
        if ((item.sources?.length ?? 1) < 2) return false;
      }

      if (licenseFilter === 'marketplace_safe') {
        if (!item.license || !marketplaceSafeLicenses.includes(item.license)) return false;
      } else if (licenseFilter === 'unspecified') {
        if (item.license) return false;
      } else if (licenseFilter !== 'all') {
        if (item.license !== licenseFilter) return false;
      }

      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.fullName.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.topics.some((t) => t.toLowerCase().includes(q)) ||
        (item.language ?? '').toLowerCase().includes(q) ||
        (item.sdk ?? '').toLowerCase().includes(q) ||
        (item.license ?? '').toLowerCase().includes(q) ||
        item.models.some((m) => m.toLowerCase().includes(q))
      );
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'stars') return b.stars - a.stars;
      if (sortBy === 'forks') return b.forks - a.forks;
      if (sortBy === 'screenshots') return b.screenshots.length - a.screenshots.length;
      return new Date(b.scrapedAt).getTime() - new Date(a.scrapedAt).getTime();
    });
    return list;
  }, [items, search, sourceFilter, licenseFilter, marketplaceSafeLicenses, category, sortBy]);

  const openDrawer = (item: CatalogItem) => {
    setActiveShotIndex(0);
    onSelectItem(item);
  };

  const handleRunDedup = async () => {
    const res = await onDeduplicate();
    setDedupMessage(
      res.mergedCount > 0
        ? `Merged ${res.mergedCount} duplicate entries (${res.total} unique items).`
        : `No duplicates found across ${res.total} items.`,
    );
    setTimeout(() => setDedupMessage(null), 4000);
  };

  const githubCount = items.filter(
    (i) => i.source === 'github' || i.sources.some((s) => s.platform === 'github'),
  ).length;
  const hfCount = items.filter(
    (i) => i.source === 'huggingface' || i.sources.some((s) => s.platform === 'huggingface'),
  ).length;
  const mergedCount = items.filter((i) => (i.sources?.length ?? 1) > 1).length;

  return (
    <div className="space-y-6">
      {/* Filter & View Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search apps, models, licenses, topics..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Source Switcher */}
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  sourceFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('github')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  sourceFilter === 'github'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                GitHub ({githubCount})
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('huggingface')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  sourceFilter === 'huggingface'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hugging Face ({hfCount})
              </button>
              {mergedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSourceFilter('merged')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    sourceFilter === 'merged'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Merged ({mergedCount})
                </button>
              )}
            </div>

            <select
              value={licenseFilter}
              onChange={(e) => setLicenseFilter(e.target.value)}
              aria-label="Filter by license"
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700"
            >
              <option value="all">License: All</option>
              <option value="marketplace_safe">License: Marketplace Safe Only</option>
              {availableLicenses.map((lic) => (
                <option key={lic} value={lic}>
                  {lic}
                </option>
              ))}
              <option value="unspecified">Unspecified License</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'newest' | 'stars' | 'forks' | 'screenshots')
              }
              aria-label="Sort catalog"
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700"
            >
              <option value="newest">Sort: Newest</option>
              <option value="stars">Sort: Stars / Likes</option>
              <option value="forks">Sort: Most Forks</option>
              <option value="screenshots">Sort: Most Screenshots</option>
            </select>

            <button
              type="button"
              onClick={handleRunDedup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
              title="Scan catalog for duplicate listings across GitHub & Hugging Face and merge them"
            >
              <GitMerge className="w-3.5 h-3.5" />
              Deduplicate
            </button>

            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded text-xs transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
                aria-label="Grid view"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded text-xs transition-colors ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
                aria-label="Table view"
              >
                <TableIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {dedupMessage && (
          <div className="text-xs text-emerald-700 font-medium">{dedupMessage}</div>
        )}

        {/* Dynamic Category Filter Tabs */}
        {availableCategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md w-fit max-w-full overflow-x-auto">
            <button
              type="button"
              onClick={() => setCategory('All')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                category === 'All'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Categories
            </button>
            {availableCategories.map(([cat, count]) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  category === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}{' '}
                <span className="font-mono tabular-nums text-slate-400 ml-1">{count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
          <h3 className="text-sm font-semibold text-slate-900">
            {items.length === 0
              ? 'Your marketplace catalog is empty'
              : 'No items match your current filter'}
          </h3>
          <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
            {items.length === 0
              ? 'Run the crawler to harvest GitHub repositories and Hugging Face Spaces across all categories.'
              : 'Clear your search query or adjust your license/source filters.'}
          </p>
          {items.length === 0 && (
            <button
              onClick={onStartScrape}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Start Scrape
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((item) => {
            const sourceText =
              item.sources.length > 1
                ? 'GitHub + Hugging Face'
                : item.source === 'huggingface'
                  ? 'Hugging Face'
                  : 'GitHub';
            return (
              <article
                key={item.id}
                onClick={() => openDrawer(item)}
                className="bg-white border border-slate-200 rounded-lg overflow-hidden hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
              >
                <div className="aspect-[16/10] w-full bg-slate-100 overflow-hidden">
                  <SafeScreenshot
                    src={item.screenshots[0] ?? ''}
                    alt={`${item.name} screenshot`}
                    title={item.fullName}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="p-4 flex-1 flex flex-col">
                  <div className="flex items-start gap-3">
                    <SafeLogo
                      src={item.logoUrl}
                      alt={`${item.name} logo`}
                      name={item.name}
                      className="w-9 h-9 rounded-md"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-slate-900 truncate">
                        {item.name}
                      </h3>
                      <div className="mt-0.5 text-xs text-slate-500 truncate">
                        {sourceText} · {item.category} · {item.license ?? 'Unspecified'}
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-slate-600 line-clamp-2 leading-relaxed flex-1">
                    {item.description}
                  </p>

                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="truncate font-mono tabular-nums">
                      {item.stars.toLocaleString()} {item.source === 'huggingface' && item.sources.length === 1 ? 'likes' : 'stars'}
                      {item.forks > 0 ? ` · ${item.forks.toLocaleString()} forks` : ''}
                      {` · ${item.screenshots.length} shot${item.screenshots.length === 1 ? '' : 's'}`}
                    </span>
                    <span className="text-blue-600 font-medium whitespace-nowrap shrink-0">
                      Inspect
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Project</th>
                  <th className="py-2.5 px-4">Sources</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">License</th>
                  <th className="py-2.5 px-4 text-right">Stars / Likes</th>
                  <th className="py-2.5 px-4 text-right">Forks</th>
                  <th className="py-2.5 px-4 text-right">Shots</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => openDrawer(item)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SafeLogo
                          src={item.logoUrl}
                          alt={`${item.name} logo`}
                          name={item.name}
                          className="w-7 h-7 rounded"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate max-w-[210px]">
                            {item.name}
                          </div>
                          <div className="text-slate-500 truncate max-w-[280px]">
                            {item.description}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {item.sources.map((s) => (s.platform === 'huggingface' ? 'HF' : 'GitHub')).join(' + ')}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {item.category}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {item.license || 'Unspecified'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      {item.stars.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {item.forks > 0 ? item.forks.toLocaleString() : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {item.screenshots.length}
                    </td>
                    <td
                      className="py-2.5 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <a
                          href={item.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1.5 text-slate-400 hover:text-slate-800 rounded"
                          aria-label={`Open ${item.fullName}`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        <button
                          onClick={() => onDeleteItem(item.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                          aria-label={`Delete ${item.fullName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail Slide-Over Drawer */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end"
          onClick={() => onSelectItem(null)}
        >
          <aside
            className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-slate-200 p-6 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-3 min-w-0">
                <SafeLogo
                  src={selectedItem.logoUrl}
                  alt={`${selectedItem.name} logo`}
                  name={selectedItem.name}
                  className="w-12 h-12 rounded-lg"
                />
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-slate-900 truncate">
                    {selectedItem.name}
                  </h2>
                  <div className="mt-1 text-xs text-slate-500">
                    {selectedItem.sources.map((s) => (s.platform === 'huggingface' ? 'Hugging Face' : 'GitHub')).join(' + ')} · {selectedItem.fullName} · {selectedItem.category}
                  </div>
                </div>
              </div>
              <button
                onClick={() => onSelectItem(null)}
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md hover:bg-slate-100"
                aria-label="Close inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Screenshot Gallery */}
            <div className="space-y-3">
              <div className="aspect-[16/10] w-full bg-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                <SafeScreenshot
                  src={
                    selectedItem.screenshots[activeShotIndex] ??
                    selectedItem.screenshots[0] ??
                    ''
                  }
                  alt={`${selectedItem.name} screenshot ${activeShotIndex + 1}`}
                  title={selectedItem.fullName}
                  className="w-full h-full object-contain bg-slate-950/5"
                />
              </div>

              {selectedItem.screenshots.length > 1 && (
                <div className="grid grid-cols-5 gap-2">
                  {selectedItem.screenshots.map((shotUrl, idx) => (
                    <button
                      key={shotUrl}
                      type="button"
                      onClick={() => setActiveShotIndex(idx)}
                      className={`aspect-[16/10] rounded overflow-hidden border transition-colors ${
                        activeShotIndex === idx
                          ? 'border-blue-600 ring-2 ring-blue-600/20'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <SafeScreenshot
                        src={shotUrl}
                        alt={`Thumbnail ${idx + 1}`}
                        title={`${selectedItem.name} ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Description & README Excerpt */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">Marketplace Description</h3>
              <p className="text-sm text-slate-700 leading-relaxed">
                {selectedItem.description}
              </p>
              {selectedItem.readmeExcerpt &&
                selectedItem.readmeExcerpt !== selectedItem.description && (
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {selectedItem.readmeExcerpt}
                  </p>
                )}
            </div>

            {/* Linked / Merged Sources */}
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Linked Sources ({selectedItem.sources.length})
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {selectedItem.sources.map((src) => (
                  <div
                    key={src.id}
                    className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900">
                        {src.platform === 'huggingface' ? 'Hugging Face Space' : 'GitHub Repository'}
                      </span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-mono text-slate-600">{src.fullName}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono tabular-nums text-slate-500">
                        {src.platform === 'huggingface'
                          ? `${src.likes.toLocaleString()} likes`
                          : `${src.stars.toLocaleString()} stars · ${src.forks.toLocaleString()} forks`}
                      </span>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1"
                      >
                        Open
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Comprehensive Scraped Metrics */}
            <div className="border-t border-slate-200 pt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Metrics</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {selectedItem.stars.toLocaleString()} stars/likes · {selectedItem.forks.toLocaleString()} forks · {selectedItem.watchers.toLocaleString()} watchers · {selectedItem.openIssues.toLocaleString()} issues
                </span>
              </div>

              {(selectedItem.sdk || selectedItem.runtimeHardware) && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">SDK &amp; Runtime</span>
                  <span className="font-mono text-slate-800">
                    {[selectedItem.sdk, selectedItem.runtimeHardware, selectedItem.runtimeStage]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              )}

              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Language / License</span>
                <span className="text-slate-800">
                  {selectedItem.language || '—'} · {selectedItem.license || 'Unspecified'}
                </span>
              </div>

              {selectedItem.models.length > 0 && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 shrink-0">Referenced Models</span>
                  <span className="font-mono text-slate-700 text-right">
                    {selectedItem.models.join(' · ')}
                  </span>
                </div>
              )}

              {selectedItem.topics.length > 0 && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 shrink-0">Topics / Tags</span>
                  <span className="text-slate-700 text-right">
                    {selectedItem.topics.join(' · ')}
                  </span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {selectedItem.sources.map((src) => (
                  <a
                    key={src.id}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {src.platform === 'huggingface' ? 'Open Space' : 'Open GitHub'}
                  </a>
                ))}
                {selectedItem.homepageUrl && (
                  <a
                    href={selectedItem.homepageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Live App
                  </a>
                )}
              </div>

              <button
                onClick={async () => {
                  const id = selectedItem.id;
                  onSelectItem(null);
                  await onDeleteItem(id);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Item
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
