import React, { useState } from 'react';
import { Plus, RefreshCw, Trash2, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { ConnectionSlot, PlatformSource } from '../types/crawler.ts';

interface ConnectionsPanelProps {
  connections: ConnectionSlot[];
  onAddConnection: (label: string, token: string, source: PlatformSource) => Promise<void>;
  onProbeConnection: (id: string) => Promise<void>;
  onToggleConnection: (id: string, enabled: boolean) => Promise<void>;
  onDeleteConnection: (id: string) => Promise<void>;
}

function formatReset(resetAt: number | null): string {
  if (!resetAt) return '—';
  const diff = resetAt - Date.now();
  if (diff <= 0) return 'Now';
  const secs = Math.ceil(diff / 1000);
  if (secs < 60) return `${secs}s`;
  return `${Math.ceil(secs / 60)}m`;
}

export const ConnectionsPanel: React.FC<ConnectionsPanelProps> = ({
  connections,
  onAddConnection,
  onProbeConnection,
  onToggleConnection,
  onDeleteConnection,
}) => {
  const [source, setSource] = useState<PlatformSource>('github');
  const [label, setLabel] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await onAddConnection(label.trim(), token.trim(), source);
      setLabel('');
      setToken('');
      setNotice('Connection verified and added to the zero-wait rotation pool.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to verify token');
    } finally {
      setBusy(false);
    }
  };

  const handleProbe = async (id: string) => {
    setProbingId(id);
    try {
      await onProbeConnection(id);
    } finally {
      setProbingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="max-w-2xl">
          <h2 className="text-base font-semibold text-slate-900">
            Optional: Add Free Tokens for Higher Throughput
          </h2>
          <p className="mt-1 text-xs text-slate-500 leading-relaxed">
            No token is required — GitHub Public REST API, GitHub Direct Web, GitHub Trending Feed, and Hugging Face Spaces API all run automatically without tokens and rotate continuously with zero waiting. Adding free tokens increases GitHub rate limits to 5,000 req/hr per token.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Platform
            </label>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as PlatformSource)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="github">GitHub</option>
              <option value="huggingface">Hugging Face</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Connection Label
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={source === 'github' ? 'e.g. GitHub Account #2' : 'e.g. HF Read Token'}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Access Token (server memory only)
            </label>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={source === 'github' ? 'ghp_... or github_pat_...' : 'hf_...'}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={busy || !token.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {busy ? 'Verifying...' : 'Verify & Add'}
            </button>
          </div>
        </form>

        {error && (
          <p className="mt-3 text-xs text-red-600 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-3 text-xs text-emerald-700 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            {notice}
          </p>
        )}
      </div>

      {/* Connections Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Rotation Pool &amp; Live Quotas
          </h3>
          <p className="text-xs text-slate-500">
            When any API cools down, scraping immediately rotates to the next ready connection or platform.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Order</th>
                <th className="py-2.5 px-4">Connection</th>
                <th className="py-2.5 px-4">Source</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Search Quota</th>
                <th className="py-2.5 px-4 text-right">Reset</th>
                <th className="py-2.5 px-4 text-right">Requests</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {connections.map((conn, index) => {
                const statusLabel =
                  conn.status === 'active'
                    ? 'Active'
                    : conn.status === 'rate_limited'
                      ? 'Cooling Down'
                      : conn.status === 'disabled'
                        ? 'Disabled'
                        : conn.status === 'error'
                          ? 'Error'
                          : 'Ready';

                const statusClass =
                  conn.status === 'active'
                    ? 'text-blue-700 font-semibold'
                    : conn.status === 'rate_limited'
                      ? 'text-amber-700 font-medium'
                      : conn.status === 'error'
                        ? 'text-red-700 font-medium'
                        : conn.status === 'disabled'
                          ? 'text-slate-400'
                          : 'text-emerald-700 font-medium';

                return (
                  <tr key={conn.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                      0{index + 1}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{conn.label}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {conn.type === 'pat'
                          ? `PAT ${conn.maskedToken ?? ''}`
                          : conn.type === 'unauthenticated_api'
                            ? 'Public REST API (token-free)'
                            : conn.type === 'direct_web'
                              ? 'Web Search & Raw (no REST quota)'
                              : conn.type === 'github_trending'
                                ? 'Trending Feed (no REST quota)'
                                : conn.maskedToken
                                  ? `HF Token ${conn.maskedToken}`
                                  : 'Spaces Public API (token-free)'}
                      </div>
                      {conn.lastError && (
                        <div className="mt-0.5 text-[11px] text-amber-700">{conn.lastError}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {conn.source === 'huggingface' ? 'Hugging Face' : 'GitHub'}
                    </td>
                    <td className={`py-3 px-4 whitespace-nowrap ${statusClass}`}>
                      {statusLabel}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {conn.type === 'pat' || conn.type === 'unauthenticated_api'
                        ? `${conn.searchRemaining ?? '—'} / ${conn.searchLimit ?? '—'}`
                        : 'Rotating'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatReset(conn.rateLimitResetAt)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {conn.requestsMade.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => handleProbe(conn.id)}
                          disabled={probingId === conn.id}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded"
                          title="Refresh quota"
                          aria-label={`Refresh quota for ${conn.label}`}
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${probingId === conn.id ? 'animate-spin' : ''}`}
                          />
                        </button>
                        <button
                          onClick={() => onToggleConnection(conn.id, !conn.enabled)}
                          className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                        >
                          {conn.enabled ? 'Disable' : 'Enable'}
                        </button>
                        {!['unauth-api', 'direct-web', 'github-trending', 'hf-spaces-api'].includes(
                          conn.id,
                        ) &&
                          !conn.id.startsWith('env-') && (
                            <button
                              onClick={() => onDeleteConnection(conn.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded"
                              title="Remove connection"
                              aria-label={`Remove ${conn.label}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
