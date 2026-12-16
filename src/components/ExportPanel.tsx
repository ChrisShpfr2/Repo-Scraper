import React, { useState } from 'react';
import { Download, Copy, Check, Trash2, Play, Save } from 'lucide-react';
import type { CatalogItem, CrawlConfig, MarketplaceCategory } from '../types/crawler.ts';

interface ExportPanelProps {
  items: CatalogItem[];
  config: CrawlConfig;
  onUpdateConfig: (partial: Partial<CrawlConfig>) => Promise<void>;
  onClearCatalog: () => Promise<void>;
}

const CATEGORY_ORDER: MarketplaceCategory[] = [
  'Vibe Coded',
  'AI & Agents',
  'Image & Video',
  'Audio & Music',
  'Games',
  'Web & SaaS',
  'Mobile & Desktop',
  'DevTools & Code',
  'Data & Analytics',
  'Design & 3D',
  'Security & Privacy',
  'Self-Hosted & Cloud',
  'Science & Hardware',
  'Productivity & Docs',
];

export const ExportPanel: React.FC<ExportPanelProps> = ({
  items,
  config,
  onUpdateConfig,
  onClearCatalog,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [webhookDraft, setWebhookDraft] = useState(config.webhookUrl ?? '');
  const [webhookSaved, setWebhookSaved] = useState(false);
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [testResponse, setTestResponse] = useState<string | null>(null);
  const [testingApi, setTestingApi] = useState(false);

  const origin = window.location.origin;
  const catalogApiUrl = `${origin}/api/v1/marketplace/catalog?licenseMode=marketplace_safe&limit=50&offset=0`;
  const deltaApiUrl = `${origin}/api/v1/marketplace/changes?since=2026-01-01T00:00:00Z`;
  const categoriesApiUrl = `${origin}/api/v1/marketplace/categories`;

  const syncSnippet = `// Example: Auto-sync your marketplace website from RepoHarvester
const res = await fetch("${origin}/api/v1/marketplace/changes?since=" + encodeURIComponent(lastSyncCursor));
const { syncCursor, items } = await res.json();

for (const app of items) {
  // Upsert into your marketplace database by app.id
  // app.sources contains all merged links (GitHub + Hugging Face)
  // app.screenshots, app.logoUrl, app.license, app.stars, app.forks
}`;

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `repoharvester-catalog-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsv = () => {
    window.location.href = '/api/catalog?format=csv';
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setWebhookError(null);
    setWebhookSaved(false);
    try {
      await onUpdateConfig({ webhookUrl: webhookDraft.trim() });
      setWebhookSaved(true);
      setTimeout(() => setWebhookSaved(false), 2500);
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Invalid webhook URL');
    }
  };

  const handleTestSyncApi = async () => {
    setTestingApi(true);
    try {
      const res = await fetch('/api/v1/marketplace/catalog?limit=3&offset=0');
      const data = await res.json();
      setTestResponse(JSON.stringify(data, null, 2));
    } finally {
      setTestingApi(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Marketplace Sync API v1 */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Marketplace Sync API
            </h2>
            <p className="mt-1 text-xs text-slate-500 max-w-2xl">
              Connect your external marketplace website to pull verified, deduplicated, and license-filtered listings automatically. Use the incremental delta feed to sync only newly scraped or updated software.
            </p>
          </div>
          <button
            type="button"
            onClick={handleTestSyncApi}
            disabled={testingApi}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {testingApi ? 'Testing...' : 'Test Sync API'}
          </button>
        </div>

        <div className="space-y-3">
          {[
            {
              key: 'catalog',
              label: 'Paginated Catalog Feed (supports ?category=, ?source=, ?licenseMode=marketplace_safe, ?sort=stars|forks|updated)',
              value: catalogApiUrl,
            },
            {
              key: 'changes',
              label: 'Incremental Delta Sync Feed (returns items updated after ?since=ISO_TIMESTAMP + new syncCursor)',
              value: deltaApiUrl,
            },
            {
              key: 'categories',
              label: 'Category, Source & License Breakdown Endpoint',
              value: categoriesApiUrl,
            },
          ].map((ep) => (
            <div key={ep.key}>
              <div className="text-xs font-medium text-slate-700 mb-1">{ep.label}</div>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={ep.value}
                  className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => copyText(ep.key, ep.value)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                >
                  {copiedKey === ep.key ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === ep.key ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Outbound Webhook Notification */}
        <form onSubmit={handleSaveWebhook} className="pt-4 border-t border-slate-200 space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            Optional Push Webhook URL (notifies your marketplace whenever a crawl batch updates the catalog)
          </label>
          <div className="flex gap-2">
            <input
              type="url"
              value={webhookDraft}
              onChange={(e) => setWebhookDraft(e.target.value)}
              placeholder="https://your-marketplace.com/api/webhooks/repoharvester"
              className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              Save Webhook
            </button>
          </div>
          {webhookSaved && (
            <p className="text-xs text-emerald-700">Webhook URL saved.</p>
          )}
          {webhookError && <p className="text-xs text-red-600">{webhookError}</p>}
        </form>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-medium text-slate-700">
              Marketplace Auto-Sync Snippet
            </span>
            <button
              type="button"
              onClick={() => copyText('snippet', syncSnippet)}
              className="text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              {copiedKey === 'snippet' ? 'Copied' : 'Copy snippet'}
            </button>
          </div>
          <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto">
            {syncSnippet}
          </pre>
        </div>

        {testResponse && (
          <div>
            <div className="text-xs font-medium text-slate-700 mb-1.5">
              Live API Response (/api/v1/marketplace/catalog?limit=3)
            </div>
            <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto max-h-72">
              {testResponse}
            </pre>
          </div>
        )}
      </div>

      {/* File Exports & Category Breakdown */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Download Snapshot Files
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Export your unified catalog as JSON or CSV for manual imports or backups.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={downloadJson}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON ({items.length})
            </button>
            <button
              onClick={downloadCsv}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {CATEGORY_ORDER.map((cat) => {
            const count = items.filter((i) => i.category === cat).length;
            return (
              <div key={cat} className="border border-slate-200 rounded-md p-3">
                <div className="text-[11px] text-slate-500 truncate">{cat}</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
                  {count}
                </div>
              </div>
            );
          })}
        </div>

        {items.length > 0 && (
          <div className="mt-5 pt-5 border-t border-slate-200 flex items-center justify-between gap-4">
            <span className="text-xs text-slate-500">
              Need to reset and rebuild the marketplace catalog from scratch?
            </span>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Saved Catalog
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearCatalog();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md"
                >
                  Confirm Delete All ({items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
