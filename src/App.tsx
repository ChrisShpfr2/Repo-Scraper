import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import type {
  CatalogItem,
  ConnectionSlot,
  CrawlConfig,
  CrawlerStatusSnapshot,
  CrawlPreset,
} from './types/crawler.ts';
import { CrawlerConsole } from './components/CrawlerConsole.tsx';
import { CatalogExplorer } from './components/CatalogExplorer.tsx';
import { ConnectionsPanel } from './components/ConnectionsPanel.tsx';
import { ExportPanel } from './components/ExportPanel.tsx';

type ActiveTab = 'crawler' | 'catalog' | 'connections' | 'export';

interface LicensePresets {
  marketplaceSafe: string[];
  copyleft: string[];
  allKnown: string[];
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('crawler');
  const [snapshot, setSnapshot] = useState<CrawlerStatusSnapshot | null>(null);
  const [presets, setPresets] = useState<CrawlPreset[]>([]);
  const [connections, setConnections] = useState<ConnectionSlot[]>([]);
  const [licensePresets, setLicensePresets] = useState<LicensePresets>({
    marketplaceSafe: ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'BSD-2-Clause', 'ISC', 'MPL-2.0'],
    copyleft: ['GPL-3.0', 'GPL-2.0', 'LGPL-3.0', 'AGPL-3.0'],
    allKnown: ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'BSD-2-Clause', 'ISC', 'MPL-2.0', 'GPL-3.0'],
  });
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [selectedCatalogItem, setSelectedCatalogItem] = useState<CatalogItem | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const lastCatalogCountRef = useRef<number>(-1);
  const lastMergedCountRef = useRef<number>(-1);

  const fetchCatalog = useCallback(async () => {
    const res = await fetch('/api/catalog');
    if (!res.ok) return;
    const data = (await res.json()) as { items: CatalogItem[] };
    setCatalog(data.items ?? []);
  }, []);

  const fetchInitial = useCallback(async () => {
    try {
      const [statusRes, catalogRes] = await Promise.all([
        fetch('/api/crawler/status'),
        fetch('/api/catalog'),
      ]);
      if (!statusRes.ok) {
        throw new Error(`Server returned HTTP ${statusRes.status}`);
      }
      const statusData = (await statusRes.json()) as {
        snapshot: CrawlerStatusSnapshot;
        presets: CrawlPreset[];
        connections: ConnectionSlot[];
        licensePresets?: LicensePresets;
      };
      setSnapshot(statusData.snapshot);
      setPresets(statusData.presets ?? []);
      setConnections(statusData.connections ?? []);
      if (statusData.licensePresets) {
        setLicensePresets(statusData.licensePresets);
      }
      lastCatalogCountRef.current = statusData.snapshot.stats.catalogCount;
      lastMergedCountRef.current = statusData.snapshot.stats.mergedCount;

      if (catalogRes.ok) {
        const catData = (await catalogRes.json()) as { items: CatalogItem[] };
        setCatalog(catData.items ?? []);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach crawler backend');
    }
  }, []);

  useEffect(() => {
    fetchInitial();

    const evtSource = new EventSource('/api/crawler/events');
    evtSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as {
          snapshot: CrawlerStatusSnapshot;
          connections: ConnectionSlot[];
        };
        setSnapshot(payload.snapshot);
        setConnections(payload.connections);

        if (
          payload.snapshot.stats.catalogCount !== lastCatalogCountRef.current ||
          payload.snapshot.stats.mergedCount !== lastMergedCountRef.current
        ) {
          lastCatalogCountRef.current = payload.snapshot.stats.catalogCount;
          lastMergedCountRef.current = payload.snapshot.stats.mergedCount;
          fetchCatalog();
        }
      } catch {
        // Ignore heartbeat
      }
    };

    return () => {
      evtSource.close();
    };
  }, [fetchInitial, fetchCatalog]);

  const handleStart = async () => {
    const res = await fetch('/api/crawler/start', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { snapshot: CrawlerStatusSnapshot };
      setSnapshot(data.snapshot);
    }
  };

  const handlePause = async () => {
    const res = await fetch('/api/crawler/pause', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { snapshot: CrawlerStatusSnapshot };
      setSnapshot(data.snapshot);
    }
  };

  const handleResetCheckpoint = async () => {
    const res = await fetch('/api/crawler/reset', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { snapshot: CrawlerStatusSnapshot };
      setSnapshot(data.snapshot);
    }
  };

  const handleUpdateConfig = async (partial: Partial<CrawlConfig>) => {
    const res = await fetch('/api/crawler/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    const data = (await res.json()) as { snapshot?: CrawlerStatusSnapshot; error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to update settings');
    }
    if (data.snapshot) setSnapshot(data.snapshot);
  };

  const handleScrapeSingleRepo = async (repo: string) => {
    const res = await fetch('/api/crawler/scrape-repo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo }),
    });
    const data = (await res.json()) as { item?: CatalogItem; error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to scrape repository');
    }
    await fetchCatalog();
    if (data.item) {
      setSelectedCatalogItem(data.item);
    }
  };

  const handleDeleteCatalogItem = async (id: string) => {
    await fetch(`/api/catalog?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await fetchCatalog();
  };

  const handleDeduplicate = async (): Promise<{ mergedCount: number; total: number }> => {
    const res = await fetch('/api/catalog/deduplicate', { method: 'POST' });
    const data = (await res.json()) as { mergedCount: number; total: number };
    await fetchCatalog();
    return data;
  };

  const handleClearCatalog = async () => {
    await fetch('/api/catalog?clearAll=true', { method: 'DELETE' });
    await fetchCatalog();
  };

  const handleAddConnection = async (
    label: string,
    token: string,
    source: 'github' | 'huggingface',
  ) => {
    const res = await fetch('/api/connections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, token, source }),
    });
    const data = (await res.json()) as { connections?: ConnectionSlot[]; error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to add connection');
    }
    if (data.connections) setConnections(data.connections);
  };

  const handleProbeConnection = async (id: string) => {
    const res = await fetch(`/api/connections/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
    });
    if (res.ok) {
      const data = (await res.json()) as { connections: ConnectionSlot[] };
      setConnections(data.connections);
    }
  };

  const handleToggleConnection = async (id: string, enabled: boolean) => {
    const res = await fetch(`/api/connections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const data = (await res.json()) as { connections: ConnectionSlot[] };
      setConnections(data.connections);
    }
  };

  const handleDeleteConnection = async (id: string) => {
    const res = await fetch(`/api/connections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { connections: ConnectionSlot[] };
      setConnections(data.connections);
    }
  };

  const isRunningOrWaiting =
    snapshot?.runStatus === 'running' || snapshot?.runStatus === 'waiting_reset';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#crawler"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('crawler');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            RepoHarvester
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
            {(
              [
                { id: 'crawler', label: 'Crawler' },
                { id: 'catalog', label: `Catalog (${catalog.length})` },
                { id: 'connections', label: 'Connections' },
                { id: 'export', label: 'API & Export' },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-slate-900 border-blue-600'
                      : 'text-slate-500 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            {isRunningOrWaiting ? (
              <button
                type="button"
                onClick={handlePause}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Pause className="w-3.5 h-3.5" />
                Pause Scrape
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStart}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                Start Scrape
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {activeTab === 'crawler' && 'GitHub & Hugging Face Crawler'}
            {activeTab === 'catalog' && 'Verified Software Catalog'}
            {activeTab === 'connections' && 'Connection Pool & Rate-Limit Rotation'}
            {activeTab === 'export' && 'Marketplace Sync API & Export'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 max-w-2xl">
            {activeTab === 'crawler' &&
              'Discover marketplace-safe open-source software and AI Spaces sorted by stars, forks, updates, or trending — with automatic deduplication and zero-wait rotation.'}
            {activeTab === 'catalog' &&
              'Inspect unified cross-platform listings, verify commercial licenses, screenshots, and logos, and merge duplicates.'}
            {activeTab === 'connections' &&
              'Rotate across built-in token-free connections and optional personal tokens with zero 60-second stalls.'}
            {activeTab === 'export' &&
              'Connect your marketplace website directly to the Sync API or export snapshots as JSON and CSV.'}
          </p>
        </div>

        {loadError && (
          <div className="mb-6 bg-white border border-red-200 rounded-lg p-4 text-xs text-red-700">
            {loadError}
          </div>
        )}

        {!snapshot ? (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse"
              />
            ))}
          </div>
        ) : (
          <>
            {activeTab === 'crawler' && (
              <CrawlerConsole
                snapshot={snapshot}
                presets={presets}
                connections={connections}
                recentCatalog={catalog}
                allKnownLicenses={licensePresets.allKnown}
                onStart={handleStart}
                onPause={handlePause}
                onResetCheckpoint={handleResetCheckpoint}
                onUpdateConfig={handleUpdateConfig}
                onScrapeSingleRepo={handleScrapeSingleRepo}
                onNavigate={setActiveTab}
                onSelectCatalogItem={(item) => {
                  setSelectedCatalogItem(item);
                  setActiveTab('catalog');
                }}
              />
            )}

            {activeTab === 'catalog' && (
              <CatalogExplorer
                items={catalog}
                selectedItem={selectedCatalogItem}
                marketplaceSafeLicenses={licensePresets.marketplaceSafe}
                onSelectItem={setSelectedCatalogItem}
                onDeleteItem={handleDeleteCatalogItem}
                onDeduplicate={handleDeduplicate}
                onStartScrape={handleStart}
              />
            )}

            {activeTab === 'connections' && (
              <ConnectionsPanel
                connections={connections}
                onAddConnection={handleAddConnection}
                onProbeConnection={handleProbeConnection}
                onToggleConnection={handleToggleConnection}
                onDeleteConnection={handleDeleteConnection}
              />
            )}

            {activeTab === 'export' && (
              <ExportPanel
                items={catalog}
                config={snapshot.config}
                onUpdateConfig={handleUpdateConfig}
                onClearCatalog={handleClearCatalog}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
