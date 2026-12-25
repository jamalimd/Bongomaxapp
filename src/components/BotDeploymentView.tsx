import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ClipboardPaste,
  Coins,
  Copy,
  ExternalLink,
  FileArchive,
  FileCode2,
  GitBranch,
  KeyRound,
  Loader2,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api.ts';
import type {
  BotDeployment,
  BotEnvSchemaField,
  BotQuota,
  BotTemplate,
  HerokuStatus,
  PageId,
  RepositoryAnalysis,
  SubscriptionPlan,
  User,
} from '../types.ts';

interface ConfigFieldState extends BotEnvSchemaField {
  value: string;
}

interface EditableConfigVar {
  id: string;
  key: string;
  value: string;
  originalValue?: string;
  isNew?: boolean;
  markedDelete?: boolean;
}

const BOT_DEPLOY_COST_COINS = 10;
const LONG_ENV_KEY_RE = /SESSION|CREDS|AUTH|TOKEN|KEY|SECRET|BASE64|CERT|PRIVATE|COOKIE|JSON/i;

function isLongEnvField(key: string, value: string): boolean {
  return LONG_ENV_KEY_RE.test(key) || value.length > 80;
}

const DEPLOY_PHASES: Array<{ id: string; label: string }> = [
  { id: 'queued', label: 'Queued' },
  { id: 'analyzing', label: 'Analyzing' },
  { id: 'creating_app', label: 'Creating App' },
  { id: 'preparing_source', label: 'Preparing Source' },
  { id: 'uploading', label: 'Uploading' },
  { id: 'building', label: 'Building' },
  { id: 'starting', label: 'Starting' },
  { id: 'success', label: 'Live' },
];

const PHASE_LABELS: Record<string, string> = {
  queued: 'Deployment queued — starting worker...',
  analyzing: 'Analyzing GitHub repository & app.json...',
  creating_app: 'Creating Heroku Team app...',
  preparing_source: 'Downloading & preparing clean source archive...',
  uploading: 'Uploading source bundle to Heroku...',
  building: 'Building bot on Heroku Cloud (streaming live logs)...',
  starting: 'Applying dyno formation & starting bot...',
  success: 'Deployment succeeded — bot is live!',
  failed: 'Deployment failed — 10 Coins refunded.',
};

export function BotDeploymentView({
  user,
  botTemplates,
  herokuStatus,
  onNavigate,
  onRefreshBootstrap,
  notify,
}: {
  user: User | null;
  quota?: BotQuota | null;
  plans?: SubscriptionPlan[];
  botTemplates: BotTemplate[];
  herokuStatus?: HerokuStatus;
  onNavigate: (page: PageId) => void;
  onSelectPlanCheckout?: (plan: SubscriptionPlan) => void;
  onRefreshBootstrap: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [viewMode, setViewMode] = useState<'templates' | 'custom_repo' | 'configure' | 'deploying' | 'my_bots'>('templates');
  const [bots, setBots] = useState<BotDeployment[]>([]);
  const [loadingBots, setLoadingBots] = useState(false);

  // Selected template or analyzed custom repo config state
  const [selectedTemplate, setSelectedTemplate] = useState<BotTemplate | null>(null);
  const [customRepoUrl, setCustomRepoUrl] = useState('');
  const [analyzingRepo, setAnalyzingRepo] = useState(false);
  const [repoAnalysis, setRepoAnalysis] = useState<RepositoryAnalysis | null>(null);
  const [analyzeError, setAnalyzeError] = useState('');

  const [loadingSchema, setLoadingSchema] = useState(false);
  const [configFields, setConfigFields] = useState<ConfigFieldState[]>([]);
  const [configRuntime, setConfigRuntime] = useState('');
  const [configBranch, setConfigBranch] = useState('');
  const [botName, setBotName] = useState('');
  const [pairSessionUrl, setPairSessionUrl] = useState('');
  const [connectionMode] = useState<'pair_code'>('pair_code');
  const [missingKeys, setMissingKeys] = useState<string[]>([]);
  const [formError, setFormError] = useState('');
  const [submittingDeploy, setSubmittingDeploy] = useState(false);

  // Custom archive fallback option
  const [showUploadOption, setShowUploadOption] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedFileBase64, setUploadedFileBase64] = useState('');

  // Live background deployment & SSE logs view state
  const [deployingBot, setDeployingBot] = useState<BotDeployment | null>(null);
  const [deployLogs, setDeployLogs] = useState('');
  const [deployPhase, setDeployPhase] = useState<string>('queued');
  const [deployAppUrl, setDeployAppUrl] = useState('');
  const [deployError, setDeployError] = useState('');
  const logsEndRef = useRef<HTMLDivElement | null>(null);

  // Logs modal on My Bots
  const [activeLogBot, setActiveLogBot] = useState<BotDeployment | null>(null);
  const [liveLogsText, setLiveLogsText] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Edit Config / ENV modal on My Bots
  const [editingConfigBot, setEditingConfigBot] = useState<BotDeployment | null>(null);
  const [editingVars, setEditingVars] = useState<EditableConfigVar[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configError, setConfigError] = useState('');

  const formTopRef = useRef<HTMLDivElement | null>(null);
  const coinsBalance = user?.coins_balance ?? 0;
  const hasEnoughCoins = coinsBalance >= BOT_DEPLOY_COST_COINS;

  async function loadBots() {
    if (!user) return;
    setLoadingBots(true);
    try {
      const data = await apiFetch<{ bots: BotDeployment[] }>('/api/bots');
      setBots(data.bots);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load your bots');
    } finally {
      setLoadingBots(false);
    }
  }

  useEffect(() => {
    if (user) {
      void loadBots();
    } else {
      setBots([]);
    }
  }, [user?.id]);

  useEffect(() => {
    if (viewMode === 'deploying') {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [deployLogs, viewMode]);

  // Open Configuration Page for a DB template
  async function openTemplateConfigPage(tpl: BotTemplate) {
    if (!user) {
      notify('error', 'Please sign in to configure and deploy a bot.');
      return;
    }
    setSelectedTemplate(tpl);
    setRepoAnalysis(null);
    setViewMode('configure');
    setLoadingSchema(true);
    setMissingKeys([]);
    setFormError('');
    setConfigRuntime('');
    setConfigBranch('');
    setBotName(tpl.name.replace(/[^a-zA-Z0-9_-]/g, '-'));
    setPairSessionUrl(tpl.pair_session_url || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const res = await apiFetch<{
        id: number;
        name: string;
        description: string;
        avatarUrl: string;
        pairSessionUrl?: string;
        defaultNodeVersion: string;
        runtime?: string;
        branch?: string;
        startCommand?: string | null;
        envSchema: BotEnvSchemaField[];
      }>(`/api/bots/templates/${tpl.id}/config`);

      setPairSessionUrl(res.pairSessionUrl || tpl.pair_session_url || '');
      setConfigRuntime(res.runtime || '');
      setConfigBranch(res.branch || '');
      setConfigFields(
        (res.envSchema || []).map((field) => ({
          ...field,
          value: field.defaultValue || '',
        })),
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load bot configuration');
      setConfigFields([
        {
          key: 'SESSION_ID',
          description: 'Paste your WhatsApp session ID.',
          defaultValue: '',
          required: true,
          value: '',
        },
        {
          key: 'OWNER_NUMBER',
          description: 'Owner WhatsApp phone number.',
          defaultValue: '',
          required: true,
          value: '',
        },
        {
          key: 'PREFIX',
          description: 'Bot command prefix.',
          defaultValue: '.',
          required: false,
          value: '.',
        },
      ]);
    } finally {
      setLoadingSchema(false);
    }
  }

  // Analyze custom public GitHub repo (using engine.js analyzeRepository)
  async function handleAnalyzeRepo(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      notify('error', 'Please sign in first.');
      return;
    }
    const repo = customRepoUrl.trim();
    if (!repo) {
      setAnalyzeError('Weka GitHub repository URL kama https://github.com/owner/repo');
      return;
    }
    setAnalyzeError('');
    setAnalyzingRepo(true);
    setRepoAnalysis(null);
    try {
      const analysis = await apiFetch<RepositoryAnalysis>('/api/repository/analyze', {
        method: 'POST',
        body: JSON.stringify({ repo }),
      });
      setRepoAnalysis(analysis);
      setSelectedTemplate(null);
      setBotName((analysis.app.name || analysis.repository.name).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40));
      setConfigRuntime(analysis.app.runtime);
      setConfigBranch(analysis.repository.branch);
      setPairSessionUrl('');
      setMissingKeys([]);
      setFormError('');
      setConfigFields(
        analysis.app.env.map((item) => ({
          key: item.key,
          description: item.description,
          defaultValue: item.value || '',
          required: item.required,
          value: item.value || '',
        })),
      );
      notify('success', `Repository analyzed: ${analysis.repository.full_name} (${analysis.app.runtime})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze repository.';
      setAnalyzeError(msg);
      notify('error', msg);
    } finally {
      setAnalyzingRepo(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      notify('error', 'Archive must be 10 MB or smaller.');
      return;
    }
    setUploadedFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedFileBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleDeployConfiguredBot(e: React.FormEvent) {
    e.preventDefault();
    if (!user || (!selectedTemplate && !repoAnalysis)) return;

    const missing: string[] = [];
    if (!botName.trim() || !/^[a-zA-Z0-9 _-]{2,40}$/.test(botName.trim())) {
      missing.push('__BOT_NAME__');
    }
    for (const field of configFields) {
      if (field.required && !field.value.trim() && !(field.defaultValue || '').trim()) {
        missing.push(field.key);
      }
    }

    if (missing.length > 0) {
      setMissingKeys(missing);
      const readableList = missing
        .map((k) => (k === '__BOT_NAME__' ? 'Bot Name' : k))
        .slice(0, 5)
        .join(', ');
      const msg = `Fill all required fields before deploying: ${readableList}${missing.length > 5 ? '...' : ''}`;
      setFormError(msg);
      notify('error', msg);
      formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    if (!hasEnoughCoins) {
      notify('error', `You need ${BOT_DEPLOY_COST_COINS} Coins (TZS 1,000) to deploy a bot. Top up Coins first.`);
      onNavigate('wallet');
      return;
    }

    setFormError('');
    setMissingKeys([]);
    setSubmittingDeploy(true);

    try {
      const payload = selectedTemplate
        ? {
            templateId: selectedTemplate.id,
            botName: botName.trim(),
            sourceType: 'github',
            connectionMode,
            envVars: configFields
              .filter((f) => f.key.trim())
              .map((f) => ({ key: f.key.trim(), value: f.value })),
          }
        : {
            githubRepo: repoAnalysis!.repository.url,
            botName: botName.trim(),
            sourceType: 'github',
            connectionMode,
            envVars: configFields
              .filter((f) => f.key.trim())
              .map((f) => ({ key: f.key.trim(), value: f.value })),
          };

      const res = await apiFetch<{ bot: BotDeployment; mode: string }>('/api/bots/deploy', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setDeployingBot(res.bot);
      setDeployLogs(res.bot.logs_text || '[Mini Heroku] Deployment queued...');
      setDeployPhase(res.bot.deploy_phase || 'queued');
      setDeployAppUrl('');
      setDeployError('');
      setViewMode('deploying');
      window.scrollTo({ top: 0, behavior: 'smooth' });

      await Promise.all([loadBots(), onRefreshBootstrap()]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Deployment failed';
      setFormError(msg);
      notify('error', msg);
    } finally {
      setSubmittingDeploy(false);
    }
  }

  // Real-time Server-Sent Events (SSE) stream using Authorization header + polling fallback
  useEffect(() => {
    if (viewMode !== 'deploying' || !deployingBot) return;
    if (deployPhase === 'success' || deployPhase === 'failed') return;

    const botId = deployingBot.id;
    const token = getAuthToken();
    const controller = new AbortController();
    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let finished = false;

    const handleComplete = async (status: string, error?: string | null, url?: string) => {
      if (finished || cancelled) return;
      finished = true;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (status === 'success' || status === 'running') {
        setDeployPhase('success');
        if (url) setDeployAppUrl(url);
        setDeployingBot((prev) => (prev ? { ...prev, status: 'running', app_url: url || prev.app_url } : prev));
        await Promise.all([loadBots(), onRefreshBootstrap()]);
        if (!cancelled) {
          notify('success', `Bot '${deployingBot.bot_name}' is live on Heroku!`);
        }
      } else if (status === 'failed') {
        setDeployPhase('failed');
        setDeployError(error || 'Deployment failed.');
        setDeployingBot((prev) => (prev ? { ...prev, status: 'failed' } : prev));
        await Promise.all([loadBots(), onRefreshBootstrap()]);
        if (!cancelled) {
          notify('error', `Bot '${deployingBot.bot_name}' failed. 10 Coins refunded.`);
        }
      }
    };

    const startPollingFallback = () => {
      if (pollTimer || cancelled || finished) return;
      pollTimer = setInterval(async () => {
        if (cancelled || finished) return;
        try {
          const res = await apiFetch<{
            logs: string;
            status: string;
            phase?: string;
            appUrl?: string;
            error?: string;
          }>(`/api/bots/${botId}/logs`);
          if (cancelled || finished) return;
          if (res.logs) setDeployLogs(res.logs);
          if (res.phase) setDeployPhase(res.phase);
          if (res.appUrl) setDeployAppUrl(res.appUrl);
          if (res.status === 'running' || res.phase === 'success') {
            await handleComplete('success', null, res.appUrl);
          } else if (res.status === 'failed' || res.phase === 'failed') {
            await handleComplete('failed', res.error);
          }
        } catch {
          // ignore transient poll failures
        }
      }, 3000);
    };

    const connectSse = async () => {
      if (!token) {
        startPollingFallback();
        return;
      }
      try {
        const res = await fetch(`/api/bots/${botId}/stream`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          startPollingFallback();
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled && !finished) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const part of parts) {
            const line = part
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const jsonText = line.slice(5).trim();
            if (!jsonText) continue;
            try {
              const event = JSON.parse(jsonText) as {
                type: string;
                status?: string;
                message?: string;
                logs?: string;
                appUrl?: string;
                error?: string | null;
                result?: { appName?: string; url?: string } | null;
              };
              if (event.type === 'init') {
                if (typeof event.logs === 'string') setDeployLogs(event.logs);
                if (event.status) setDeployPhase(event.status);
                if (event.appUrl) setDeployAppUrl(event.appUrl);
              } else if (event.type === 'status') {
                if (event.status) setDeployPhase(event.status);
              } else if (event.type === 'log') {
                if (event.status) setDeployPhase(event.status);
                if (event.message) {
                  setDeployLogs((prev) => (prev ? `${prev}\n${event.message}` : event.message!));
                }
              } else if (event.type === 'complete') {
                await handleComplete(
                  event.status || 'failed',
                  event.error,
                  event.result?.url,
                );
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
        if (!finished && !cancelled) {
          startPollingFallback();
        }
      } catch {
        if (!cancelled && !finished) {
          startPollingFallback();
        }
      }
    };

    void connectSse();

    return () => {
      cancelled = true;
      controller.abort();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [viewMode, deployingBot?.id]);

  async function handleCustomArchiveDeploy(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!botName.trim() || !uploadedFileBase64) {
      notify('error', 'Provide a bot name and select a source archive file.');
      return;
    }
    if (!hasEnoughCoins) {
      notify('error', `You need ${BOT_DEPLOY_COST_COINS} Coins to deploy.`);
      onNavigate('wallet');
      return;
    }
    setSubmittingDeploy(true);
    try {
      const res = await apiFetch<{ bot: BotDeployment }>('/api/bots/deploy', {
        method: 'POST',
        body: JSON.stringify({
          botName: botName.trim(),
          sourceType: 'upload',
          uploadedFileName,
          uploadedFileBase64,
          connectionMode,
          envVars: [],
        }),
      });
      setDeployingBot(res.bot);
      setDeployLogs(res.bot.logs_text || '[Mini Heroku] Deployment queued...');
      setDeployPhase(res.bot.deploy_phase || 'queued');
      setDeployAppUrl('');
      setDeployError('');
      setShowUploadOption(false);
      setUploadedFileName('');
      setUploadedFileBase64('');
      setViewMode('deploying');
      await Promise.all([loadBots(), onRefreshBootstrap()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Upload deployment failed');
    } finally {
      setSubmittingDeploy(false);
    }
  }

  async function handleBotAction(id: number, action: 'start' | 'stop' | 'restart' | 'delete') {
    try {
      await apiFetch(`/api/bots/${id}/${action}`, { method: 'POST' });
      notify('success', `Bot ${action} completed.`);
      await Promise.all([loadBots(), onRefreshBootstrap()]);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : `Failed to ${action} bot`);
    }
  }

  async function openLogsModal(bot: BotDeployment) {
    setActiveLogBot(bot);
    setLiveLogsText(bot.logs_text);
    setLoadingLogs(true);
    try {
      const res = await apiFetch<{ logs: string }>(`/api/bots/${bot.id}/logs`);
      setLiveLogsText(res.logs);
    } catch {
      // keep existing logs
    } finally {
      setLoadingLogs(false);
    }
  }

  function populateEditingVars(configVars: Record<string, string>) {
    const entries = Object.entries(configVars || {}).sort(([a], [b]) => {
      const aLong = LONG_ENV_KEY_RE.test(a) ? 0 : 1;
      const bLong = LONG_ENV_KEY_RE.test(b) ? 0 : 1;
      if (aLong !== bLong) return aLong - bLong;
      return a.localeCompare(b);
    });
    setEditingVars(
      entries.map(([key, value], idx) => ({
        id: `existing-${key}-${idx}`,
        key,
        value: String(value ?? ''),
        originalValue: String(value ?? ''),
        isNew: false,
        markedDelete: false,
      })),
    );
  }

  async function openEditConfigModal(bot: BotDeployment) {
    setEditingConfigBot(bot);
    setEditingVars([]);
    setConfigError('');
    setLoadingConfig(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        configVars: Record<string, string>;
      }>(`/api/bots/${bot.id}/config`);
      populateEditingVars(res.configVars || {});
    } catch (err) {
      setConfigError(
        err instanceof Error ? err.message : 'Imeshindikana kusoma config vars kutoka Heroku.',
      );
    } finally {
      setLoadingConfig(false);
    }
  }

  async function handleSaveBotConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!editingConfigBot) return;

    const updates: Array<{ key: string; value?: string; delete?: boolean }> = [];
    for (const item of editingVars) {
      const key = item.key.trim();
      if (!key) {
        if (item.isNew && !item.value.trim()) continue;
        setConfigError('Kila variable lazima iwe na jina (mfano: SESSION_ID).');
        return;
      }
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
        setConfigError(`Jina '${key}' si sahihi. Tumia herufi kubwa, namba na underscore tu.`);
        return;
      }
      if (item.markedDelete) {
        if (!item.isNew) {
          updates.push({ key, delete: true });
        }
        continue;
      }
      if (item.isNew || item.value !== item.originalValue) {
        if (!item.value.trim()) {
          if (item.isNew) continue;
          setConfigError(`'${key}' haiwezi kuwa tupu. Tumia kitufe cha Remove kuifuta.`);
          return;
        }
        updates.push({ key, value: item.value });
      }
    }

    if (updates.length === 0) {
      setConfigError('Hakuna mabadiliko mapya ya kuhifadhi.');
      return;
    }

    setConfigError('');
    setSavingConfig(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        configVars: Record<string, string>;
        message?: string;
      }>(`/api/bots/${editingConfigBot.id}/config`, {
        method: 'PATCH',
        body: JSON.stringify({ envVars: updates }),
      });
      populateEditingVars(res.configVars || {});
      notify(
        'success',
        res.message || 'Config vars zimehifadhiwa kwenye Heroku. Bot inaji-restart.',
      );
      await loadBots();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Imeshindikana kuhifadhi config vars kwenye Heroku.';
      setConfigError(msg);
      notify('error', msg);
    } finally {
      setSavingConfig(false);
    }
  }

  const renderEnvFieldsForm = () => {
    const requiredCount = configFields.filter((f) => f.required).length;

    const handlePasteIntoField = async (idx: number, keyName: string) => {
      try {
        if (!navigator.clipboard?.readText) {
          notify('info', 'Paste manually into this field.');
          return;
        }
        const clip = await navigator.clipboard.readText();
        if (!clip) {
          notify('info', 'Clipboard is empty.');
          return;
        }
        setConfigFields((prev) => prev.map((f, i) => (i === idx ? { ...f, value: clip } : f)));
        setMissingKeys((prev) => prev.filter((k) => k !== keyName));
        notify('success', `Pasted into ${keyName || 'field'}.`);
      } catch {
        notify('info', 'Allow clipboard permission or paste manually.');
      }
    };

    return (
      <form
        onSubmit={handleDeployConfiguredBot}
        noValidate
        className="bp-card-gold rounded-2xl p-5 sm:p-6 space-y-6"
      >
        {formError && (
          <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {herokuStatus && !herokuStatus.configured && (
          <div className="p-4 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-start gap-2.5 text-xs text-amber-200">
            <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>
              Heroku haijaunganishwa bado. Admin anapaswa kuweka <code>HEROKU_API_KEY</code> na{' '}
              <code>HEROKU_TEAM</code> kabla ya ku-deploy.
            </span>
          </div>
        )}

        {!hasEnoughCoins && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/35 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-200">
              You have <span className="font-bold tabular-nums">{coinsBalance} Coins</span>. You need{' '}
              <span className="font-bold tabular-nums">10 Coins</span> to deploy.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold"
            >
              Top Up Coins
            </button>
          </div>
        )}

        {/* Bot Name */}
        <div className="space-y-4">
          <div>
            <label className="flex items-center justify-between text-xs font-bold text-white mb-2">
              <span className="inline-flex items-center gap-1.5">
                <span>Bot Name</span>
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/18 border border-rose-500/40 text-rose-300">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                Required
              </span>
            </label>
            <div className="relative">
              <input
                type="text"
                value={botName}
                onChange={(e) => {
                  setBotName(e.target.value);
                  setMissingKeys((prev) => prev.filter((k) => k !== '__BOT_NAME__'));
                }}
                placeholder="e.g. CypherX"
                className={`w-full min-h-[46px] pl-4 pr-12 rounded-xl bg-[#070713]/90 border text-sm font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300/70 transition-colors ${
                  missingKeys.includes('__BOT_NAME__')
                    ? 'border-rose-500 ring-1 ring-rose-500/40 bg-rose-500/10'
                    : 'border-amber-300/35'
                }`}
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-violet-500/20 border border-violet-400/35 flex items-center justify-center pointer-events-none">
                <Bot className="w-4 h-4 text-violet-200" />
              </span>
            </div>
            {missingKeys.includes('__BOT_NAME__') && (
              <p className="text-[11px] text-rose-400 mt-1">Enter a valid Bot Name (2–40 characters).</p>
            )}
          </div>

          {/* WhatsApp Session ID */}
          <div>
            <label className="flex items-center gap-2 text-xs font-bold text-white mb-2">
              <span className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                <MessageCircle className="w-3 h-3 text-emerald-400" />
              </span>
              <span>WhatsApp Session ID</span>
            </label>
            {pairSessionUrl && /^https?:\/\//i.test(pairSessionUrl) ? (
              <a
                href={pairSessionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-r from-emerald-600/90 via-cyan-600/90 to-violet-600/90 hover:brightness-110 text-white text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/15 border border-emerald-300/25"
              >
                <KeyRound className="w-4 h-4 text-amber-200" />
                <span>Get Session ID (Pair)</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <div className="w-full min-h-[46px] px-4 rounded-xl bg-[#070713]/85 border border-white/12 text-xs text-slate-400 flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 text-amber-300 shrink-0" />
                <span>Paste your Session ID below</span>
              </div>
            )}
          </div>
        </div>

        {/* Loaded app.json / .env Fields */}
        <div className="space-y-4 pt-3 border-t border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/35 flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-4 h-4 text-violet-300" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-display font-bold text-white">Required &amp; Optional Settings</h2>
                <p className="text-[11px] text-slate-400 truncate">
                  Loaded {configFields.length} variables ({requiredCount} required)
                  {configRuntime ? (
                    <>
                      {' · '}Runtime: <span className="text-cyan-300 font-medium">{configRuntime}</span>
                    </>
                  ) : null}
                  {configBranch ? (
                    <>
                      {' · '}Branch: <span className="text-violet-300 font-medium">{configBranch}</span>
                    </>
                  ) : null}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                setConfigFields((prev) => [
                  ...prev,
                  {
                    key: '',
                    description: 'Custom setting',
                    defaultValue: '',
                    required: false,
                    value: '',
                  },
                ])
              }
              className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 font-bold whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg hover:bg-cyan-500/10 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Custom Field</span>
            </button>
          </div>

          <div className="space-y-3.5">
            {configFields.map((field, idx) => {
              const isMissing = missingKeys.includes(field.key);
              const isLong = isLongEnvField(field.key, field.value);
              return (
                <div
                  key={`${field.key}-${idx}`}
                  className={`p-3.5 sm:p-4 rounded-2xl border transition-colors space-y-2.5 ${
                    isMissing
                      ? 'bg-rose-500/10 border-rose-500/60'
                      : 'bg-gradient-to-br from-[#121028]/95 to-[#090917]/95 border-violet-400/28 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-violet-600/25 border border-violet-400/45 shadow-[0_0_14px_rgba(139,92,246,0.35)] flex items-center justify-center shrink-0">
                        <KeyRound className="w-4 h-4 text-violet-200" />
                      </span>
                      {field.description === 'Custom setting' && !field.defaultValue ? (
                        <input
                          type="text"
                          placeholder="VARIABLE_NAME"
                          value={field.key}
                          onChange={(e) =>
                            setConfigFields((prev) =>
                              prev.map((f, i) =>
                                i === idx ? { ...f, key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') } : f,
                              ),
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-cyan-300"
                        />
                      ) : (
                        <span className="text-xs sm:text-sm font-mono font-bold text-white tracking-wide truncate">
                          {field.key}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {(isLong || field.value.length > 0) && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 tabular-nums">
                          {field.value.length.toLocaleString()} chars
                        </span>
                      )}
                      {field.required ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/18 border border-rose-500/40 text-rose-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                          Required
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-400">
                          Optional
                        </span>
                      )}
                      {!field.required && (
                        <button
                          type="button"
                          onClick={() => setConfigFields((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-400"
                          title="Remove field"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="relative flex items-start gap-2">
                    <textarea
                      rows={isLong ? 4 : 1}
                      value={field.value}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfigFields((prev) => prev.map((f, i) => (i === idx ? { ...f, value: val } : f)));
                        if (val.trim()) {
                          setMissingKeys((prev) => prev.filter((k) => k !== field.key));
                        }
                      }}
                      placeholder={
                        field.defaultValue
                          ? `Default: ${field.defaultValue}`
                          : isLong
                            ? `Paste ${field.key} yote hapa (hadi herufi 65,536)...`
                            : `Enter ${field.key}...`
                      }
                      className={`flex-1 px-3.5 py-2.5 rounded-xl bg-[#05050f]/85 border text-xs sm:text-sm text-white font-mono break-all resize-y leading-relaxed placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 ${
                        isLong ? 'min-h-[108px]' : 'min-h-[44px]'
                      } ${isMissing ? 'border-rose-500' : 'border-white/12'}`}
                    />
                    <button
                      type="button"
                      onClick={() => void handlePasteIntoField(idx, field.key)}
                      title={`Paste ${field.key}`}
                      aria-label={`Paste ${field.key}`}
                      className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-violet-500/25 border border-white/12 hover:border-violet-400/50 text-slate-200 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                    >
                      <ClipboardPaste className="w-4 h-4" />
                    </button>
                  </div>

                  {isLong && (
                    <p className="text-[11px] text-cyan-300/80">
                      Sehemu hii imepanuliwa — inachukua base64 session ndefu yote (hadi herufi 65,536).
                    </p>
                  )}
                  {field.description && (
                    <p className="text-[11px] text-slate-400 leading-relaxed">{field.description}</p>
                  )}
                  {isMissing && (
                    <p className="text-[11px] font-medium text-rose-400">
                      {field.key} is required — please fill this field to deploy.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Violet-to-Gold Deploy Bot CTA */}
        <button
          type="submit"
          disabled={submittingDeploy}
          className="w-full min-h-[54px] px-5 py-3 rounded-2xl bg-gradient-to-r from-[#5b21b6] via-[#7c3aed] to-[#b45309] hover:brightness-110 disabled:opacity-50 border border-amber-300/45 shadow-[0_10px_32px_rgba(124,58,237,0.35),0_0_20px_rgba(245,158,11,0.18)] text-white text-sm sm:text-base font-display font-extrabold tracking-wide transition-all flex items-center justify-between gap-3"
        >
          {submittingDeploy ? (
            <span className="w-full flex items-center justify-center gap-2">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Starting Deployment...</span>
            </span>
          ) : (
            <>
              <span className="flex items-center gap-2.5">
                <Rocket className="w-5 h-5 text-white" />
                <span>Deploy Bot ({BOT_DEPLOY_COST_COINS} Coins)</span>
              </span>
              <span className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-300 to-amber-500 border border-amber-100/70 flex items-center justify-center shadow shrink-0">
                <Coins className="w-4 h-4 text-slate-950" />
              </span>
            </>
          )}
        </button>
      </form>
    );
  };

  // CONFIGURE PAGE FOR SELECTED TEMPLATE
  if (viewMode === 'configure' && selectedTemplate) {
    return (
      <div ref={formTopRef} className="space-y-6 max-w-3xl mx-auto">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setViewMode('templates');
              setSelectedTemplate(null);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-white/15 hover:border-cyan-400/50 text-xs font-semibold text-slate-200 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Bot Templates</span>
          </button>

          <span className="px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5" />
            <span>{BOT_DEPLOY_COST_COINS} Coins / Deploy</span>
          </span>
        </div>

        <div className="bp-card-gold rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                Repository Ready
              </p>
              <h1 className="text-xl sm:text-2xl font-display font-extrabold text-white truncate">
                {selectedTemplate.name}
              </h1>
            </div>
            <span className="w-11 h-11 rounded-full bg-violet-500/15 border border-violet-400/40 shadow-[0_0_18px_rgba(139,92,246,0.3)] flex items-center justify-center shrink-0">
              <GitBranch className="w-5 h-5 text-violet-200" />
            </span>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] font-mono">
            {configRuntime && (
              <span className="px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-400/35 text-violet-200 inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                {configRuntime}
              </span>
            )}
            {configBranch && (
              <span className="px-2.5 py-1 rounded-lg bg-cyan-500/12 border border-cyan-400/30 text-cyan-200 inline-flex items-center gap-1">
                <GitBranch className="w-3 h-3" />
                {configBranch}
              </span>
            )}
            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/12 text-slate-200 inline-flex items-center gap-1">
              <FileCode2 className="w-3 h-3 text-amber-300" />
              app.json
            </span>
          </div>

          <div className="flex items-center gap-3">
            {selectedTemplate.avatar_url ? (
              <img
                src={selectedTemplate.avatar_url}
                alt={selectedTemplate.name}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-violet-400/40 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-violet-500/20 border border-violet-400/35 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5 text-violet-200" />
              </div>
            )}
            <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">{selectedTemplate.description}</p>
          </div>
        </div>

        {loadingSchema ? (
          <div className="jamali-surface rounded-2xl p-12 text-center space-y-4">
            <Loader2 className="w-10 h-10 text-cyan-400 animate-spin mx-auto" />
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-white">Analyzing Repository &amp; app.json...</h2>
              <p className="text-xs text-slate-400">
                Reading env variables, runtime, buildpacks, and Procfile for {selectedTemplate.name}
              </p>
            </div>
          </div>
        ) : (
          renderEnvFieldsForm()
        )}
      </div>
    );
  }

  // LIVE SSE DEPLOYMENT CONSOLE
  if (viewMode === 'deploying' && deployingBot) {
    const isFailed = deployPhase === 'failed' || deployingBot.status === 'failed';
    const isRunning = deployPhase === 'success' || deployingBot.status === 'running';
    const activePhaseIndex = DEPLOY_PHASES.findIndex((p) => p.id === deployPhase);

    return (
      <div className="space-y-6 max-w-3xl mx-auto">
        <div
          className={`jamali-surface-elevated rounded-2xl p-6 sm:p-8 space-y-5 border ${
            isFailed ? 'border-rose-500/40' : isRunning ? 'border-emerald-500/40' : 'border-cyan-500/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className={`w-12 h-12 rounded-2xl border flex items-center justify-center ${
                  isFailed
                    ? 'bg-rose-500/15 border-rose-400/30'
                    : isRunning
                      ? 'bg-emerald-500/15 border-emerald-400/30'
                      : 'bg-cyan-500/15 border-cyan-400/30'
                }`}
              >
                {isFailed ? (
                  <AlertCircle className="w-6 h-6 text-rose-400" />
                ) : isRunning ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                ) : (
                  <Loader2 className="w-6 h-6 text-cyan-400 animate-spin" />
                )}
              </div>
              <div>
                <p
                  className={`text-xs font-semibold uppercase ${
                    isFailed ? 'text-rose-400' : isRunning ? 'text-emerald-400' : 'text-cyan-400'
                  }`}
                >
                  {isFailed ? 'Deployment Failed' : isRunning ? 'Deployment Live' : `Phase: ${deployPhase.replace('_', ' ')}`}
                </p>
                <h1 className="text-xl sm:text-2xl font-bold text-white">{deployingBot.bot_name}</h1>
                <p className="text-xs text-slate-300 mt-0.5">
                  {deployError && isFailed
                    ? `${deployError} (10 Coins refunded)`
                    : PHASE_LABELS[deployPhase] || 'Deploying via Mini Heroku Engine...'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isRunning && deployAppUrl && /^https?:\/\//i.test(deployAppUrl) && (
                <a
                  href={deployAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 hover:bg-emerald-500/30 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5"
                >
                  <span>Open App</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setViewMode('my_bots')}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
              >
                Go to My Bots
              </button>
            </div>
          </div>

          {/* Step-by-step phase progress */}
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
            {DEPLOY_PHASES.map((step, idx) => {
              const done = isRunning || (activePhaseIndex > idx && !isFailed);
              const current = !isRunning && !isFailed && activePhaseIndex === idx;
              return (
                <div
                  key={step.id}
                  className={`px-1.5 py-2 rounded-lg text-center border text-[10px] font-semibold transition-colors ${
                    done
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                      : current
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 animate-pulse'
                        : isFailed && activePhaseIndex === idx
                          ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                          : 'bg-white/[0.03] border-white/10 text-slate-500'
                  }`}
                >
                  {step.label}
                </div>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#04050c] border border-white/10 p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-white/10">
              <span className="text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                <span>Live Deployment Console (SSE Stream)</span>
              </span>
              <span
                className={`text-[11px] font-medium ${
                  isFailed
                    ? 'text-rose-400'
                    : isRunning
                      ? 'text-emerald-400'
                      : 'text-cyan-300 animate-pulse'
                }`}
              >
                {isFailed ? 'FAILED' : isRunning ? 'LIVE' : 'STREAMING'}
              </span>
            </div>
            <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap max-h-[52vh] overflow-y-auto leading-relaxed">
              {deployLogs || 'Preparing deployment logs...'}
              <div ref={logsEndRef} />
            </pre>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {/* Header + Coins Balance */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-cyan-400 uppercase">WHATSAPP BOT CLOUD</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">WhatsApp Bot Deployment</h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Deploy from a verified template or analyze any public GitHub repository directly on Heroku Team Cloud with live build logs. Each deployment costs{' '}
            <span className="text-amber-300 font-semibold">10 Coins (TZS 1,000)</span> (refunded automatically if a build fails).
          </p>
        </div>

        <div className="jamali-surface-elevated rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-4 shrink-0 border border-amber-400/25">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-amber-300" />
            <span className="text-slate-300">Available Coins:</span>
          </div>
          <span className="text-base font-bold text-amber-300 tabular-nums">{coinsBalance} Coins</span>
        </div>
      </div>

      {/* Top View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
          <button
            type="button"
            onClick={() => setViewMode('templates')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              viewMode === 'templates' ? 'bg-violet-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            Bot Templates ({botTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('custom_repo');
              setSelectedTemplate(null);
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              viewMode === 'custom_repo' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Custom GitHub Repo</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('my_bots')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              viewMode === 'my_bots' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            My Bots ({bots.length})
          </button>
        </div>

        {!hasEnoughCoins && (
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Coins className="w-4 h-4" />
            <span>Buy 10+ Coins</span>
          </button>
        )}
      </div>

      {viewMode === 'custom_repo' ? (
        <div ref={formTopRef} className="space-y-6 max-w-3xl">
          <form onSubmit={handleAnalyzeRepo} className="jamali-surface rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-white">Analyze &amp; Deploy Any Public GitHub Repository</h2>
              <p className="text-xs text-slate-400 mt-1">
                Inasoma <code>app.json</code>, <code>package.json</code>, <code>Procfile</code>, na <code>requirements.txt</code> moja kwa moja kabla ya ku-deploy kwenye Heroku.
              </p>
            </div>

            {analyzeError && (
              <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{analyzeError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <GitBranch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={customRepoUrl}
                  onChange={(e) => setCustomRepoUrl(e.target.value)}
                  placeholder="https://github.com/owner/repository"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={analyzingRepo}
                className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0"
              >
                {analyzingRepo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                <span>{analyzingRepo ? 'Analyzing...' : 'Analyze Repo'}</span>
              </button>
            </div>
          </form>

          {repoAnalysis && (
            <div className="space-y-5">
              <div className="bp-card-gold rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                      Repository Ready
                    </p>
                    <h3 className="text-xl sm:text-2xl font-display font-extrabold text-white break-all">
                      {repoAnalysis.repository.full_name}
                    </h3>
                  </div>
                  <span className="w-11 h-11 rounded-full bg-violet-500/15 border border-violet-400/40 shadow-[0_0_18px_rgba(139,92,246,0.3)] flex items-center justify-center shrink-0">
                    <GitBranch className="w-5 h-5 text-violet-200" />
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                  <span className="px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-400/35 text-violet-200 inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    {repoAnalysis.app.runtime}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-cyan-500/12 border border-cyan-400/30 text-cyan-200 inline-flex items-center gap-1">
                    <GitBranch className="w-3 h-3" />
                    {repoAnalysis.repository.branch}
                  </span>
                  {repoAnalysis.app.hasProcfile && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 inline-flex items-center gap-1">
                      <FileCode2 className="w-3 h-3" />
                      Procfile
                    </span>
                  )}
                  {repoAnalysis.app.hasAppJson && (
                    <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/15 text-slate-200">
                      {'{}'} app.json
                    </span>
                  )}
                </div>

                {repoAnalysis.app.description && (
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-full bg-violet-500/20 border border-violet-400/35 flex items-center justify-center shrink-0">
                      <Bot className="w-4 h-4 text-violet-200" />
                    </span>
                    <p className="text-xs text-slate-300 leading-relaxed">{repoAnalysis.app.description}</p>
                  </div>
                )}

                {repoAnalysis.app.startCommand && (
                  <div className="rounded-xl bg-[#050510]/90 border border-white/12 px-3 py-2.5 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-cyan-500/12 border border-cyan-400/30 flex items-center justify-center shrink-0">
                        <Terminal className="w-4 h-4 text-cyan-300" />
                      </span>
                      <p className="text-[11px] sm:text-xs font-mono text-slate-400 truncate">
                        Start command:{' '}
                        <span className="text-cyan-300 font-semibold">{repoAnalysis.app.startCommand}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(repoAnalysis.app.startCommand || '');
                          notify('success', 'Start command copied.');
                        }
                      }}
                      title="Copy start command"
                      aria-label="Copy start command"
                      className="min-w-[36px] min-h-[36px] rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {renderEnvFieldsForm()}
            </div>
          )}
        </div>
      ) : viewMode === 'templates' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 sm:gap-6">
            {botTemplates.map((tpl) => (
              <div
                key={tpl.id}
                onClick={() => void openTemplateConfigPage(tpl)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void openTemplateConfigPage(tpl);
                  }
                }}
                className="group cursor-pointer flex flex-col"
              >
                <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-white/10 group-hover:border-cyan-400/60 shadow-lg transition-all">
                  {tpl.avatar_url ? (
                    <img
                      src={tpl.avatar_url}
                      alt={tpl.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#141530] via-[#0b0c1a] to-[#1f1229] flex flex-col items-center justify-center p-4 text-center">
                      <Bot className="w-12 h-12 text-violet-400 mb-2" />
                      <span className="text-sm font-bold text-white">{tpl.name}</span>
                    </div>
                  )}
                </div>

                <div className="pt-2.5 px-1 flex-1 flex flex-col justify-between space-y-2.5">
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-amber-300 uppercase">10 Coins · Ready</p>
                    <h2 className="text-sm sm:text-base font-bold text-white line-clamp-1 group-hover:text-amber-300 transition-colors">
                      {tpl.name}
                    </h2>
                    <p className="text-[11px] sm:text-xs text-slate-400 line-clamp-2 leading-relaxed">
                      {tpl.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void openTemplateConfigPage(tpl);
                    }}
                    className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                  >
                    <Rocket className="w-3.5 h-3.5" />
                    <span>Deploy</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Optional Custom Archive Upload */}
          <div className="jamali-surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">Have Your Own Custom Bot Package?</h3>
                <p className="text-xs text-slate-400">
                  Upload a zipped bot archive directly (.zip, .tar.gz, .tgz, .js) for 10 Coins.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUploadOption((v) => !v)}
                className="px-4 py-2 rounded-xl border border-white/15 hover:border-cyan-400/50 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{showUploadOption ? 'Hide Upload' : 'Upload Bot Package'}</span>
              </button>
            </div>

            {showUploadOption && (
              <form onSubmit={handleCustomArchiveDeploy} className="space-y-4 pt-3 border-t border-white/10">
                <input
                  type="text"
                  required
                  value={botName}
                  onChange={(e) => setBotName(e.target.value)}
                  placeholder="Bot Name (e.g. CustomBot)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white"
                />

                <label className="flex flex-col items-center justify-center gap-2 border border-dashed border-white/20 rounded-xl p-5 cursor-pointer hover:border-cyan-400/60 transition-colors">
                  <FileArchive className="w-6 h-6 text-cyan-400" />
                  <span className="text-xs text-slate-200 font-medium">
                    {uploadedFileName || 'Choose .zip, .tar.gz, .tgz, .js, or .json (max 10 MB)'}
                  </span>
                  <input
                    type="file"
                    accept=".zip,.tar.gz,.tgz,.js,.json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                <button
                  type="submit"
                  disabled={submittingDeploy}
                  className="px-6 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                >
                  {submittingDeploy ? 'Deploying...' : 'Deploy Package (10 Coins)'}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : (
        /* MY BOTS TAB */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-white">My Bots ({bots.length})</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadBots()}
                className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingBots ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('templates')}
                className="text-xs font-bold text-cyan-300 hover:text-cyan-200 px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/30"
              >
                + Deploy New Bot
              </button>
            </div>
          </div>

          {bots.length === 0 ? (
            <div className="jamali-surface rounded-2xl p-10 text-center space-y-3">
              <Bot className="w-9 h-9 text-slate-500 mx-auto" />
              <p className="text-base font-semibold text-white">No bots deployed yet</p>
              <p className="text-xs text-slate-400">
                Choose a bot template or analyze a GitHub repository, fill in its settings, and launch with 10 Coins.
              </p>
              <button
                type="button"
                onClick={() => setViewMode('templates')}
                className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold"
              >
                Browse Bot Templates
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {bots.map((bot) => (
                <div key={bot.id} className="jamali-surface rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-bold uppercase ${
                            bot.status === 'running'
                              ? 'text-emerald-400'
                              : bot.status === 'stopped'
                                ? 'text-amber-400'
                                : bot.status === 'failed'
                                  ? 'text-rose-400'
                                  : 'text-cyan-400'
                          }`}
                        >
                          {bot.status === 'provisioning' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {bot.status === 'provisioning' && bot.deploy_phase
                            ? bot.deploy_phase.replace('_', ' ')
                            : bot.status}
                        </span>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-400 truncate font-mono text-[11px]">
                          {bot.heroku_app_name}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-white mt-1 truncate">{bot.bot_name}</h3>
                      {bot.app_url && /^https?:\/\//i.test(bot.app_url) && (
                        <a
                          href={bot.app_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 mt-0.5"
                        >
                          <span>{bot.app_url}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {bot.status === 'stopped' ? (
                        <button
                          onClick={() => handleBotAction(bot.id, 'start')}
                          className="p-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300"
                          title="Start"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                      ) : bot.status === 'running' ? (
                        <button
                          onClick={() => handleBotAction(bot.id, 'stop')}
                          className="p-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300"
                          title="Stop"
                        >
                          <Square className="w-4 h-4" />
                        </button>
                      ) : null}
                      {bot.status === 'running' && (
                        <button
                          onClick={() => handleBotAction(bot.id, 'restart')}
                          className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200"
                          title="Restart"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        disabled={
                          bot.status === 'provisioning' ||
                          bot.status === 'failed' ||
                          bot.status === 'deleted'
                        }
                        onClick={() => void openEditConfigModal(bot)}
                        className="px-2.5 py-2 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 disabled:opacity-40 text-violet-200 inline-flex items-center gap-1.5 text-xs font-semibold"
                        title="Edit Config / ENV"
                      >
                        <SlidersHorizontal className="w-4 h-4" />
                        <span className="hidden sm:inline">Config</span>
                      </button>
                      <button
                        onClick={() => {
                          if (bot.status === 'provisioning') {
                            setDeployingBot(bot);
                            setDeployLogs(bot.logs_text || '');
                            setDeployPhase(bot.deploy_phase || 'building');
                            setDeployAppUrl('');
                            setDeployError('');
                            setViewMode('deploying');
                          } else {
                            void openLogsModal(bot);
                          }
                        }}
                        className="p-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300"
                        title="View Live Logs"
                      >
                        <Terminal className="w-4 h-4" />
                      </button>
                      <button
                        disabled={bot.status === 'provisioning'}
                        onClick={() => handleBotAction(bot.id, 'delete')}
                        className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 text-rose-300"
                        title={bot.status === 'provisioning' ? 'Wait for deployment to finish' : 'Delete'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {bot.pair_code && (
                    <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-black/40 border border-white/10">
                      <div>
                        <p className="text-[11px] text-slate-400">WhatsApp Pair Code</p>
                        <p className="text-base font-mono font-bold text-amber-300 tracking-widest">
                          {bot.pair_code}
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          void navigator.clipboard.writeText(bot.pair_code);
                          notify('info', 'Pair code copied.');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-white/10 hover:border-cyan-400/50 text-xs text-slate-200 flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Runtime Logs Modal */}
      {activeLogBot && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="jamali-surface-elevated rounded-2xl max-w-3xl w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div>
                <p className="text-xs text-cyan-400 uppercase">{activeLogBot.status}</p>
                <h3 className="text-base font-semibold text-white">
                  Bot Runtime Logs — {activeLogBot.bot_name}
                </h3>
              </div>
              <button
                onClick={() => setActiveLogBot(null)}
                className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-white"
              >
                Close
              </button>
            </div>
            <div className="p-5 bg-[#05050b]">
              <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap max-h-[60vh] overflow-y-auto leading-relaxed">
                {loadingLogs ? 'Fetching live bot logs...' : liveLogsText || 'No logs recorded yet.'}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Edit Config / ENV Modal */}
      {editingConfigBot && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveBotConfig}
            className="jamali-surface-elevated rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-white/10">
              <div>
                <p className="text-[11px] font-mono text-violet-300 uppercase tracking-wider">
                  {editingConfigBot.heroku_app_name}
                </p>
                <h3 className="text-base sm:text-lg font-bold text-white mt-0.5">
                  Edit Config / ENV — {editingConfigBot.bot_name}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Badilisha, ongeza, au futa variables za Heroku. Ukibonyeza Save, bot inaji-restart automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingConfigBot(null)}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 bg-[#07070f]">
              {configError && (
                <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-start gap-2.5 text-xs text-rose-200">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{configError}</span>
                </div>
              )}

              {loadingConfig ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                  <span>Inasoma config vars kutoka Heroku...</span>
                </div>
              ) : (
                <>
                  {editingVars.length === 0 && !configError && (
                    <div className="p-6 text-center rounded-xl border border-dashed border-white/15 text-xs text-slate-400">
                      Hakuna config vars zilizowekwa bado. Bonyeza &ldquo;Add Variable&rdquo; kuongeza.
                    </div>
                  )}

                  {editingVars.map((item, idx) => {
                    const isLong = isLongEnvField(item.key, item.value);
                    return (
                      <div
                        key={item.id}
                        className={`p-3.5 rounded-xl border space-y-2 transition-colors ${
                          item.markedDelete
                            ? 'bg-rose-500/10 border-rose-500/40 opacity-75'
                            : 'bg-white/[0.03] border-white/10'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {item.isNew ? (
                            <input
                              type="text"
                              value={item.key}
                              placeholder="VARIABLE_NAME"
                              disabled={item.markedDelete}
                              onChange={(e) => {
                                const cleaned = e.target.value
                                  .toUpperCase()
                                  .replace(/[^A-Z0-9_]/g, '');
                                setEditingVars((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, key: cleaned } : row)),
                                );
                              }}
                              className="px-2.5 py-1 rounded-lg bg-black/40 border border-white/15 text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-400"
                            />
                          ) : (
                            <span
                              className={`text-xs font-mono font-bold tracking-wide ${
                                item.markedDelete ? 'line-through text-rose-300' : 'text-white'
                              }`}
                            >
                              {item.key}
                            </span>
                          )}

                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                              {item.value.length.toLocaleString()} chars
                            </span>
                            {item.isNew && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                New
                              </span>
                            )}
                            {item.markedDelete ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingVars((prev) =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, markedDelete: false } : row,
                                    ),
                                  )
                                }
                                className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] text-white inline-flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Undo</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.isNew) {
                                    setEditingVars((prev) => prev.filter((_, i) => i !== idx));
                                  } else {
                                    setEditingVars((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, markedDelete: true } : row,
                                      ),
                                    );
                                  }
                                }}
                                className="px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-[11px] text-rose-300 inline-flex items-center gap-1"
                                title="Remove variable"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {item.markedDelete ? (
                          <p className="text-[11px] text-rose-300">
                            Itafutwa kwenye Heroku ukibonyeza Save Changes.
                          </p>
                        ) : (
                          <textarea
                            rows={isLong ? 5 : 2}
                            value={item.value}
                            spellCheck={false}
                            autoComplete="off"
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setEditingVars((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, value: nextVal } : row)),
                              );
                            }}
                            placeholder={`Enter ${item.key || 'value'} (inachukua base64 session ndefu yote)...`}
                            className={`w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs sm:text-sm text-white font-mono break-all resize-y leading-relaxed focus:outline-none focus:border-cyan-400 ${
                              isLong ? 'min-h-[120px]' : 'min-h-[54px]'
                            }`}
                          />
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-t border-white/10 bg-[#0a0a14]">
              <button
                type="button"
                disabled={loadingConfig || savingConfig}
                onClick={() =>
                  setEditingVars((prev) => [
                    ...prev,
                    {
                      id: `new-${Date.now()}-${prev.length}`,
                      key: '',
                      value: '',
                      isNew: true,
                      markedDelete: false,
                    },
                  ])
                }
                className="px-3.5 py-2 rounded-xl border border-white/15 hover:border-cyan-400/50 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Variable</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingConfigBot(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loadingConfig || savingConfig}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 hover:brightness-110 disabled:opacity-50 text-xs font-bold text-white inline-flex items-center gap-1.5"
                >
                  {savingConfig ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
