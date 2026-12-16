import React, { useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Plus,
  Check,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import type {
  CatalogItem,
  ConnectionSlot,
  CrawlConfig,
  CrawlerStatusSnapshot,
  CrawlPreset,
  CrawlSortBy,
  LicenseMode,
  PlatformSource,
} from '../types/crawler.ts';
import { SafeLogo, SafeScreenshot } from './SafeImage.tsx';

interface CrawlerConsoleProps {
  snapshot: CrawlerStatusSnapshot;
  presets: CrawlPreset[];
  connections: ConnectionSlot[];
  recentCatalog: CatalogItem[];
  allKnownLicenses: string[];
  onStart: () => void;
  onPause: () => void;
  onResetCheckpoint: () => void;
  onUpdateConfig: (partial: Partial<CrawlConfig>) => Promise<void>;
  onScrapeSingleRepo: (repo: string) => Promise<void>;
  onNavigate: (tab: 'crawler' | 'catalog' | 'connections' | 'export') => void;
  onSelectCatalogItem: (item: CatalogItem) => void;
}

function formatCountdown(targetMs: number | null): string {
  if (!targetMs) return '';
  const diffSec = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${secs}s`;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const CrawlerConsole: React.FC<CrawlerConsoleProps> = ({
  snapshot,
  presets,
  connections,
  recentCatalog,
  allKnownLicenses,
  onStart,
  onPause,
  onResetCheckpoint,
  onUpdateConfig,
  onScrapeSingleRepo,
  onNavigate,
  onSelectCatalogItem,
}) => {
  const [singleRepoInput, setSingleRepoInput] = useState('');
  const [singleRepoBusy, setSingleRepoBusy] = useState(false);
  const [singleRepoError, setSingleRepoError] = useState<string | null>(null);
  const [customQueryDraft, setCustomQueryDraft] = useState(snapshot.config.customQuery);
  const [batchLimitDraft, setBatchLimitDraft] = useState(
    snapshot.config.maxItemsPerRun > 0 ? String(snapshot.config.maxItemsPerRun) : '',
  );

  React.useEffect(() => {
    setBatchLimitDraft(
      snapshot.config.maxItemsPerRun > 0 ? String(snapshot.config.maxItemsPerRun) : '',
    );
  }, [snapshot.config.maxItemsPerRun]);

  const isRunning = snapshot.runStatus === 'running';
  const isWaiting = snapshot.runStatus === 'waiting_reset';

  const toggleSource = (src: PlatformSource) => {
    const curr = snapshot.config.enabledSources;
    if (curr.includes(src) && curr.length === 1) return;
    const next = curr.includes(src) ? curr.filter((s) => s !== src) : [...curr, src];
    onUpdateConfig({ enabledSources: next });
  };

  const togglePreset = (presetId: string) => {
    const current = snapshot.config.selectedPresetIds;
    const next = current.includes(presetId)
      ? current.filter((id) => id !== presetId)
      : [...current, presetId];
    onUpdateConfig({ scrapeAllCategories: false, selectedPresetIds: next });
  };

  const toggleAllowedLicense = (lic: string) => {
    const current = snapshot.config.allowedLicenses;
    const next = current.includes(lic)
      ? current.filter((l) => l !== lic)
      : [...current, lic];
    onUpdateConfig({ licenseMode: 'custom', allowedLicenses: next });
  };

  const handleSingleScrape = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleRepoInput.trim()) return;
    setSingleRepoError(null);
    setSingleRepoBusy(true);
    try {
      await onScrapeSingleRepo(singleRepoInput.trim());
      setSingleRepoInput('');
    } catch (err) {
      setSingleRepoError(err instanceof Error ? err.message : 'Unable to extract item');
    } finally {
      setSingleRepoBusy(false);
    }
  };

  const statusLabel = (() => {
    switch (snapshot.runStatus) {
      case 'running':
        return 'Running';
      case 'paused':
        return 'Paused (Saved)';
      case 'waiting_reset':
        return `Cooling (${formatCountdown(snapshot.stats.waitingUntil)})`;
      case 'completed':
        return 'Batch Complete';
      default:
        return 'Ready';
    }
  })();

  const statusTextColor = (() => {
    switch (snapshot.runStatus) {
      case 'running':
        return 'text-emerald-700';
      case 'waiting_reset':
        return 'text-amber-700';
      case 'paused':
        return 'text-slate-700';
      default:
        return 'text-slate-900';
    }
  })();

  return (
    <div className="space-y-8">
      {/* Top 4-column summary metric strip */}
      <section
        aria-label="Crawl Metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
      >
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Unique Marketplace Catalog</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {snapshot.stats.catalogCount.toLocaleString()}
            </span>
            <button
              onClick={() => onNavigate('catalog')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
            >
              Browse catalog
            </button>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            GH {snapshot.stats.githubCount} · HF {snapshot.stats.huggingfaceCount} · {snapshot.stats.mergedCount} merged
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Current Run Progress</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {snapshot.stats.acceptedThisRun}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {snapshot.config.maxItemsPerRun > 0
                ? `/ ${snapshot.config.maxItemsPerRun} target`
                : '· Unlimited'}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {snapshot.stats.inspectedThisRun} inspected · {snapshot.stats.mergedThisRun} merged · {snapshot.stats.licenseFilteredThisRun} license filtered
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Active Connection</div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className={`text-sm font-semibold truncate ${statusTextColor}`}>
              {snapshot.activeConnectionLabel || statusLabel}
            </span>
            <button
              onClick={() => onNavigate('connections')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
            >
              Pool ({connections.filter((c) => c.enabled).length})
            </button>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            {statusLabel} · {snapshot.stats.failoverCount} rotation{snapshot.stats.failoverCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Multi-Source Checkpoint</div>
          <div className="mt-1.5 text-sm font-mono tabular-nums font-semibold text-slate-900 truncate">
            GH Q#{snapshot.checkpoint.githubQueryIndex + 1} P{snapshot.checkpoint.githubPage} · HF Q#{snapshot.checkpoint.hfQueryIndex + 1} P{snapshot.checkpoint.hfPage}
          </div>
          <div className="mt-2 text-xs text-slate-500 truncate">
            {snapshot.checkpoint.lastQuery
              ? `Last: ${snapshot.checkpoint.lastQuery}`
              : `Saved at ${formatTime(snapshot.checkpoint.savedAt)}`}
          </div>
        </div>
      </section>

      {/* Main Split: Configuration & Failover Chain vs Live Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Crawl Configuration & Single Repo Tester */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Crawl Strategy, Licenses &amp; Rotation
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Configure how discovery starts, commercial-safe license rules, and deduplication.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {isRunning || isWaiting ? (
                  <button
                    onClick={onPause}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Save &amp; Pause
                  </button>
                ) : (
                  <button
                    onClick={onStart}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {snapshot.checkpoint.githubPage > 1 ||
                    snapshot.checkpoint.hfPage > 1 ||
                    snapshot.checkpoint.githubQueryIndex > 0 ||
                    snapshot.checkpoint.hfQueryIndex > 0
                      ? 'Resume Checkpoint'
                      : 'Start Scrape'}
                  </button>
                )}
                <button
                  onClick={onResetCheckpoint}
                  title="Reset queues to page 1 without deleting your saved catalog"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Queue
                </button>
              </div>
            </div>

            {/* Platform Sources, Start Order & Category Scope */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-slate-200">
              <div>
                <div className="text-xs font-medium text-slate-700 mb-2">Platform Sources</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'github', label: 'GitHub' },
                      { id: 'huggingface', label: 'Hugging Face' },
                    ] as const
                  ).map((src) => {
                    const active = snapshot.config.enabledSources.includes(src.id);
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => toggleSource(src.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-blue-50/70 border-blue-600 text-slate-900'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {src.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">
                  Start Scraping By
                </label>
                <select
                  value={snapshot.config.crawlSortBy}
                  onChange={(e) => onUpdateConfig({ crawlSortBy: e.target.value as CrawlSortBy })}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                >
                  <option value="stars">Most Stars / Likes</option>
                  <option value="forks">Most Forks</option>
                  <option value="updated">Recently Updated</option>
                  <option value="trending">Trending / Active</option>
                </select>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-700 mb-2">Category Scope</div>
                <div className="inline-flex p-0.5 bg-slate-100 rounded-md border border-slate-200">
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ scrapeAllCategories: true })}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      snapshot.config.scrapeAllCategories
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All ({presets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ scrapeAllCategories: false })}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      !snapshot.config.scrapeAllCategories
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Custom
                  </button>
                </div>
              </div>
            </div>

            {/* Marketplace License Policy */}
            <div className="mt-5 pb-5 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-900">
                    Marketplace License Filter
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Defaults to permissive licenses safe for listing &amp; commercializing without copyleft or all-rights-reserved risk.
                  </p>
                </div>
                <select
                  value={snapshot.config.licenseMode}
                  onChange={(e) => onUpdateConfig({ licenseMode: e.target.value as LicenseMode })}
                  aria-label="License filter policy"
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-800"
                >
                  <option value="marketplace_safe">Marketplace Safe (MIT, Apache-2.0, BSD, ISC, MPL-2.0)</option>
                  <option value="permissive_and_copyleft">Permissive + Copyleft (includes GPL/LGPL/AGPL)</option>
                  <option value="custom">Custom License List</option>
                  <option value="all">All Licenses (No License Filter)</option>
                </select>
              </div>

              {snapshot.config.licenseMode === 'custom' && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {allKnownLicenses.map((lic) => {
                      const active = snapshot.config.allowedLicenses.includes(lic);
                      return (
                        <button
                          key={lic}
                          type="button"
                          onClick={() => toggleAllowedLicense(lic)}
                          className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                            active
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          {lic}
                        </button>
                      );
                    })}
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={snapshot.config.allowUnspecifiedLicense}
                      onChange={(e) =>
                        onUpdateConfig({ allowUnspecifiedLicense: e.target.checked })
                      }
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Allow items with unspecified license (not recommended for commercial marketplaces)
                  </label>
                </div>
              )}
            </div>

            {/* Category Presets */}
            <div className="mt-5">
              <div className="text-xs font-medium text-slate-700 mb-2">
                {snapshot.config.scrapeAllCategories
                  ? `Sweeping all ${presets.length} GitHub & Hugging Face category streams automatically`
                  : 'Select specific marketplace category streams'}
              </div>

              {!snapshot.config.scrapeAllCategories ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                  {presets.map((preset) => {
                    const selected = snapshot.config.selectedPresetIds.includes(preset.id);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => togglePreset(preset.id)}
                        className={`text-left p-2.5 rounded-md border transition-colors ${
                          selected
                            ? 'bg-blue-50/60 border-blue-600 text-slate-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {preset.label}
                          </span>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                              selected
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {selected && <Check className="w-3 h-3" />}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                          {preset.source === 'huggingface' ? 'Hugging Face' : 'GitHub'} · {preset.category}
                        </p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600 leading-relaxed">
                  Covers all 14 GitHub categories and all 6 Hugging Face Space categories, deduplicating cross-platform matches and skipping already-scraped items automatically.
                </div>
              )}
            </div>

            {/* Custom Query & Thresholds */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Extra Custom Queries (comma-separated)
                </label>
                <input
                  type="text"
                  value={customQueryDraft}
                  onChange={(e) => setCustomQueryDraft(e.target.value)}
                  onBlur={() => {
                    if (customQueryDraft !== snapshot.config.customQuery) {
                      onUpdateConfig({ customQuery: customQueryDraft });
                    }
                  }}
                  placeholder="e.g. topic:cursor, comfyui, webgpu"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Min Stars / Likes
                </label>
                <input
                  type="number"
                  min={0}
                  value={snapshot.config.minStars}
                  onChange={(e) => onUpdateConfig({ minStars: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Batch Limit <span className="text-slate-400 font-normal">(0 / empty = unlimited)</span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={batchLimitDraft}
                  placeholder="Unlimited"
                  onChange={(e) => {
                    const raw = e.target.value;
                    setBatchLimitDraft(raw);
                    if (raw.trim() === '' || Number(raw) <= 0) {
                      onUpdateConfig({ maxItemsPerRun: 0 });
                    } else {
                      onUpdateConfig({ maxItemsPerRun: Math.floor(Number(raw)) });
                    }
                  }}
                  onBlur={() => {
                    if (batchLimitDraft.trim() === '' || Number(batchLimitDraft) <= 0) {
                      setBatchLimitDraft('');
                      if (snapshot.config.maxItemsPerRun !== 0) {
                        onUpdateConfig({ maxItemsPerRun: 0 });
                      }
                    }
                  }}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Quality Gate & Rotation Toggles */}
            <div className="mt-5 pt-5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={snapshot.config.requireScreenshots}
                  onChange={(e) => onUpdateConfig({ requireScreenshots: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  <span className="block text-xs font-medium text-slate-900">
                    Require Verified Screenshots
                  </span>
                  <span className="block text-xs text-slate-500">
                    Skips items without real screenshots or Space preview thumbnails.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={snapshot.config.requireLogo}
                  onChange={(e) => onUpdateConfig({ requireLogo: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  <span className="block text-xs font-medium text-slate-900">
                    Require Logo &amp; Description
                  </span>
                  <span className="block text-xs text-slate-500">
                    Extracts README logo or author avatar and clean summary.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={snapshot.config.rotateSourcesEachBatch}
                  onChange={(e) => onUpdateConfig({ rotateSourcesEachBatch: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  <span className="block text-xs font-medium text-slate-900">
                    Zero-Wait Source &amp; API Rotation
                  </span>
                  <span className="block text-xs text-slate-500">
                    Rotates between GitHub API, Direct Web, Trending, and Hugging Face with no 60s stalls.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={snapshot.config.autoFailover}
                  onChange={(e) => onUpdateConfig({ autoFailover: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  <span className="block text-xs font-medium text-slate-900">
                    Auto-Save &amp; Background Cooldown
                  </span>
                  <span className="block text-xs text-slate-500">
                    Saves checkpoints on rate limits and re-enables APIs automatically after reset.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Single Repository / Space Direct Scrape */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Scrape Specific GitHub Repo or Hugging Face Space
              </h3>
              <p className="text-xs text-slate-500">
                Enter <span className="font-mono">owner/repo</span>, <span className="font-mono">hf:owner/space</span>, or a full URL. Duplicates across platforms merge automatically.
              </p>
            </div>
            <form onSubmit={handleSingleScrape} className="flex gap-2">
              <input
                type="text"
                value={singleRepoInput}
                onChange={(e) => setSingleRepoInput(e.target.value)}
                placeholder="owner/repo or https://huggingface.co/spaces/enzostvs/deepsite"
                className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={singleRepoBusy || !singleRepoInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {singleRepoBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Extract Item
              </button>
            </form>
            {singleRepoError && (
              <p className="mt-2 text-xs text-red-600 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {singleRepoError}
              </p>
            )}
          </div>
        </div>

        {/* Right: Active Rotation Chain & Live Crawler Feed */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Rotation &amp; Failover Pool
              </h3>
              <button
                onClick={() => onNavigate('connections')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
              >
                Manage Pool
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 mt-1">
              {connections.map((conn, idx) => {
                const statusText =
                  conn.status === 'active'
                    ? 'Active'
                    : conn.status === 'rate_limited'
                      ? `Cooling ${formatCountdown(conn.rateLimitResetAt)}`
                      : conn.status === 'disabled'
                        ? 'Disabled'
                        : conn.status === 'error'
                          ? 'Error'
                          : 'Ready';

                const statusTone =
                  conn.status === 'active'
                    ? 'text-blue-700 font-semibold'
                    : conn.status === 'rate_limited'
                      ? 'text-amber-700 font-medium'
                      : conn.status === 'disabled' || conn.status === 'error'
                        ? 'text-slate-400'
                        : 'text-emerald-700 font-medium';

                return (
                  <div
                    key={conn.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-slate-400">
                          0{idx + 1}
                        </span>
                        <span className="font-medium text-slate-900 truncate">
                          {conn.label}
                        </span>
                      </div>
                      <div className="mt-0.5 pl-6 text-slate-500 font-mono tabular-nums">
                        {conn.type === 'direct_web' ||
                        conn.type === 'github_trending' ||
                        conn.type === 'hf_spaces_api'
                          ? `${conn.source === 'huggingface' ? 'Hugging Face' : 'GitHub Web'} · ${conn.requestsMade} req`
                          : `Search ${conn.searchRemaining ?? '?'}/${conn.searchLimit ?? '?'} · ${conn.requestsMade} req`}
                      </div>
                    </div>
                    <span className={`whitespace-nowrap shrink-0 ${statusTone}`}>
                      {statusText}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Crawl Log */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Live Scraper Activity
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {snapshot.logs.length} events
              </span>
            </div>
            <div className="mt-3 max-h-96 overflow-y-auto space-y-2 pr-1">
              {snapshot.logs.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  Start scraping to view discovery, license filtering, deduplication, and rotation events.
                </p>
              ) : (
                snapshot.logs.map((log) => {
                  const tone =
                    log.level === 'success'
                      ? 'text-emerald-700'
                      : log.level === 'warn'
                        ? 'text-amber-700'
                        : log.level === 'error'
                          ? 'text-red-700'
                          : 'text-slate-600';
                  return (
                    <div
                      key={log.id}
                      className="text-xs leading-relaxed border-b border-slate-100 pb-2 last:border-b-0"
                    >
                      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                        <span>{formatTime(log.timestamp)}</span>
                        {log.connectionLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{log.connectionLabel}</span>
                          </>
                        )}
                      </div>
                      <div className={`mt-0.5 ${tone}`}>{log.message}</div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Verified Captures Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">
            Recent Verified Captures
          </h2>
          {recentCatalog.length > 0 && (
            <button
              onClick={() => onNavigate('catalog')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
            >
              View all {snapshot.stats.catalogCount} items
            </button>
          )}
        </div>

        {recentCatalog.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
            <h3 className="text-sm font-semibold text-slate-900">
              No marketplace items scraped yet
            </h3>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              Click Start Scrape above to harvest Marketplace-Safe open-source software across all GitHub and Hugging Face Spaces categories.
            </p>
            <button
              onClick={onStart}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Start Scraping Now
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {recentCatalog.slice(0, 6).map((item) => {
              const sourceLabel =
                item.sources.length > 1
                  ? 'GitHub + Hugging Face'
                  : item.source === 'huggingface'
                    ? 'Hugging Face'
                    : 'GitHub';
              return (
                <article
                  key={item.id}
                  onClick={() => onSelectCatalogItem(item)}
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
                          {sourceLabel} · {item.category} · {item.license ?? 'Unspecified'}
                        </div>
                      </div>
                      <a
                        href={item.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-slate-400 hover:text-slate-700 p-1"
                        aria-label={`Open ${item.fullName}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <p className="mt-2.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
