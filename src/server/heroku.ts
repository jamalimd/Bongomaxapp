import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Response } from 'express';
import { db } from './db.ts';
import { decryptSecret, maskSecret } from './security.ts';

const execFileAsync = promisify(execFile);

const HEROKU_API_BASE = 'https://api.heroku.com';
const MAX_GITHUB_TARBALL_BYTES = 40 * 1024 * 1024; // 40 MB safety cap

export const DEFAULT_HEROKU_TEAM = 'new-team2028';

export type DeploymentPhase =
  | 'queued'
  | 'analyzing'
  | 'creating_app'
  | 'preparing_source'
  | 'uploading'
  | 'building'
  | 'starting'
  | 'success'
  | 'failed';

export interface ParsedGithubRepo {
  owner: string;
  repo: string;
  url: string;
}

export interface AnalyzedEnvVar {
  key: string;
  required: boolean;
  description: string;
  value: string;
}

export interface RepositoryAnalysis {
  success: boolean;
  repository: {
    name: string;
    full_name: string;
    description: string;
    branch: string;
    url: string;
    html_url: string;
    private: boolean;
  };
  app: {
    name: string;
    description: string;
    runtime: 'nodejs' | 'python' | 'custom' | 'unknown';
    env: AnalyzedEnvVar[];
    buildpacks: Array<{ url?: string } | string>;
    formation: Record<string, { quantity?: number; size?: string }>;
    processes: Record<string, string>;
    startCommand: string | null;
    hasAppJson: boolean;
    hasPackageJson: boolean;
    hasProcfile: boolean;
  };
}

export interface DeploymentResult {
  app: Record<string, unknown>;
  appName: string;
  appId: string;
  buildId: string;
  url: string;
  build: Record<string, unknown>;
}

export interface DeploymentJob {
  id: string;
  botId: number;
  userId: number;
  status: DeploymentPhase;
  logs: string[];
  clients: Set<Response>;
  createdAt: number;
  updatedAt: number;
  appName: string | null;
  appId: string | null;
  buildId: string | null;
  error: string | null;
  result: DeploymentResult | null;
  analysis?: RepositoryAnalysis;
}

/* =========================================================
   HEROKU CREDENTIALS & TEAM SETTINGS
========================================================= */

export function normalizeHerokuApiKey(raw: string): string {
  let key = raw.trim();
  key = key.replace(/^HEROKU_API_KEY\s*=\s*/i, '').trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/^Bearer\s+/i, '').trim();
  key = key.replace(/[\r\n\t]+/g, '').trim();
  return key;
}

function getStoredHerokuApiKey(): string {
  const row = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'heroku_api_key_encrypted'")
    .get() as { value: string } | undefined;
  if (row?.value) {
    return normalizeHerokuApiKey(decryptSecret(row.value));
  }
  return '';
}

function getEnvHerokuApiKey(): string {
  return normalizeHerokuApiKey(process.env.HEROKU_API_KEY || '');
}

export function getHerokuApiKey(): string {
  const storedKey = getStoredHerokuApiKey();
  if (storedKey) return storedKey;
  return getEnvHerokuApiKey();
}

export function getHerokuTeam(): string {
  const envTeam = (process.env.HEROKU_TEAM || '').trim();
  if (envTeam) return envTeam;

  const row = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'heroku_team'")
    .get() as { value: string } | undefined;
  return (row?.value || '').trim() || DEFAULT_HEROKU_TEAM;
}

function getDefaultRegion(): 'us' | 'eu' {
  const row = db
    .prepare("SELECT value FROM platform_settings WHERE key = 'heroku_default_region'")
    .get() as { value: string } | undefined;
  return row?.value === 'eu' ? 'eu' : 'us';
}

export function getHerokuKeyStatus(): {
  configured: boolean;
  masked: string;
  source: 'env' | 'settings' | 'none';
  team: string;
} {
  const team = getHerokuTeam();
  const storedKey = getStoredHerokuApiKey();
  if (storedKey) {
    return { configured: true, masked: maskSecret(storedKey), source: 'settings', team };
  }
  const envKey = getEnvHerokuApiKey();
  if (envKey) {
    return { configured: true, masked: maskSecret(envKey), source: 'env', team };
  }
  return { configured: false, masked: '', source: 'none', team };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function herokuHeaders(apiKey?: string, extra: Record<string, string> = {}): Record<string, string> {
  const resolved = normalizeHerokuApiKey(apiKey || getHerokuApiKey());
  return {
    Authorization: `Bearer ${resolved}`,
    Accept: 'application/vnd.heroku+json; version=3',
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function herokuRequest<T = Record<string, unknown>>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const apiKey = getHerokuApiKey();
  if (!apiKey) {
    throw new Error('HEROKU_API_KEY haijawekwa kwenye Secrets au Admin Panel.');
  }

  const response = await fetch(`${HEROKU_API_BASE}${endpoint}`, {
    ...options,
    headers: {
      ...herokuHeaders(apiKey),
      ...(options.headers as Record<string, string> | undefined),
    },
    signal: options.signal ?? AbortSignal.timeout(30000),
  });

  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { message: text };
  }

  if (!response.ok) {
    const detail =
      typeof data.message === 'string'
        ? data.message
        : typeof data.error === 'string'
          ? data.error
          : text;
    throw new Error(`Heroku API (${response.status}): ${String(detail || 'Request failed').slice(0, 260)}`);
  }

  return data as T;
}

export async function verifyHerokuAccount(
  overrideKey?: string,
  overrideTeam?: string,
): Promise<{
  ok: boolean;
  email?: string;
  name?: string;
  team?: string;
  teams?: string[];
  source?: 'input' | 'settings' | 'env' | 'none';
  error?: string;
}> {
  const cleanedOverride = overrideKey ? normalizeHerokuApiKey(overrideKey) : '';
  const storedKey = !cleanedOverride ? getStoredHerokuApiKey() : '';
  const envKey = !cleanedOverride && !storedKey ? getEnvHerokuApiKey() : '';
  const apiKey = cleanedOverride || storedKey || envKey;
  const source: 'input' | 'settings' | 'env' | 'none' = cleanedOverride
    ? 'input'
    : storedKey
      ? 'settings'
      : envKey
        ? 'env'
        : 'none';
  const teamName = (overrideTeam !== undefined ? overrideTeam : getHerokuTeam()).trim();
  if (!apiKey) {
    return { ok: false, source, error: 'Heroku API key is not configured.' };
  }
  try {
    const res = await fetch(`${HEROKU_API_BASE}/account`, {
      headers: herokuHeaders(apiKey),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 401) {
        return {
          ok: false,
          source,
          error: `Heroku API rejected key (401 via ${source}): ${body.slice(0, 120)} — Key ime-expire, imebatilishwa (revoked), au si sahihi.`,
        };
      }
      return {
        ok: false,
        source,
        error: `Heroku API rejected key (${res.status} via ${source}): ${body.slice(0, 160)}`,
      };
    }
    const data = (await res.json()) as { email?: string; name?: string };

    let availableTeams: string[] = [];
    const teamsRes = await fetch(`${HEROKU_API_BASE}/teams`, {
      headers: herokuHeaders(apiKey),
      signal: AbortSignal.timeout(15000),
    });
    if (teamsRes.ok) {
      const teamsJson = (await teamsRes.json()) as Array<{ name: string }>;
      availableTeams = teamsJson.map((t) => t.name).filter(Boolean);
    }

    if (teamName) {
      const teamCheck = await fetch(`${HEROKU_API_BASE}/teams/${encodeURIComponent(teamName)}`, {
        headers: herokuHeaders(apiKey),
        signal: AbortSignal.timeout(15000),
      });
      if (!teamCheck.ok) {
        const body = await teamCheck.text();
        return {
          ok: false,
          source,
          email: data.email,
          name: data.name,
          teams: availableTeams,
          error: `Heroku Team '${teamName}' verification failed (${teamCheck.status}): ${body.slice(0, 140)}`,
        };
      }
    }

    return {
      ok: true,
      source,
      email: data.email,
      name: data.name,
      team: teamName || undefined,
      teams: availableTeams,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to reach Heroku API' };
  }
}

/* =========================================================
   GITHUB URL PARSING & ANALYSIS (from SILA / Mini Heroku Engine)
========================================================= */

export function parseGithubUrl(input: string): ParsedGithubRepo {
  let value = String(input || '').trim();

  if (/^(www\.)?github\.com\//i.test(value)) {
    value = `https://${value}`;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('GitHub repository URL si sahihi.');
  }

  if (
    url.protocol !== 'https:' ||
    !['github.com', 'www.github.com'].includes(url.hostname.toLowerCase())
  ) {
    throw new Error('Tumia URL kama https://github.com/owner/repository');
  }

  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error('GitHub repository URL lazima iwe na owner na repository.');
  }

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');

  if (!/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('Owner au jina la GitHub repository si sahihi.');
  }

  return {
    owner,
    repo,
    url: `https://github.com/${owner}/${repo}`,
  };
}

async function githubRequest<T = Record<string, unknown>>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'mini-heroku',
    },
    signal: AbortSignal.timeout(30000),
  });

  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error('Repository haipo, si public, au URL si sahihi.');
    }
    throw new Error(
      typeof data.message === 'string' && data.message
        ? data.message
        : `GitHub API error: ${response.status}`,
    );
  }

  return data as T;
}

async function getGithubRepository(owner: string, repo: string) {
  return githubRequest<{
    name: string;
    full_name: string;
    description?: string;
    default_branch?: string;
    html_url: string;
    private: boolean;
  }>(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
}

async function getGithubFile(
  owner: string,
  repo: string,
  branch: string,
  filename: string,
): Promise<string | null> {
  const url =
    `https://raw.githubusercontent.com/` +
    `${encodeURIComponent(owner)}/` +
    `${encodeURIComponent(repo)}/` +
    `${encodeURIComponent(branch)}/` +
    filename;

  const response = await fetch(url, {
    headers: { 'User-Agent': 'mini-heroku' },
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) return null;
  return response.text();
}

function parseAppJsonEnv(appJson: Record<string, unknown>): AnalyzedEnvVar[] {
  const env = (appJson?.env || {}) as Record<string, unknown>;
  return Object.entries(env).map(([key, definition]) => {
    if (definition && typeof definition === 'object' && !Array.isArray(definition)) {
      const def = definition as {
        required?: boolean;
        description?: string;
        value?: unknown;
        default?: unknown;
      };
      return {
        key,
        required: def.required !== false,
        description: def.description || `Value for ${key}`,
        value:
          def.value !== undefined && def.value !== null
            ? String(def.value)
            : def.default !== undefined && def.default !== null
              ? String(def.default)
              : '',
      };
    }
    return {
      key,
      required: false,
      description: `Value for ${key}`,
      value: definition == null ? '' : String(definition),
    };
  });
}

export async function analyzeRepository(repoUrl: string): Promise<RepositoryAnalysis> {
  const github = parseGithubUrl(repoUrl);
  const repository = await getGithubRepository(github.owner, github.repo);

  if (repository.private) {
    throw new Error('Repository hii ni private. Kwa sasa mfumo unahitaji public repository.');
  }

  const branch = repository.default_branch || 'main';

  const [appJsonText, packageJsonText, procfileText, requirementsText] = await Promise.all([
    getGithubFile(github.owner, github.repo, branch, 'app.json'),
    getGithubFile(github.owner, github.repo, branch, 'package.json'),
    getGithubFile(github.owner, github.repo, branch, 'Procfile'),
    getGithubFile(github.owner, github.repo, branch, 'requirements.txt'),
  ]);

  let appJson: Record<string, unknown> = {};
  let packageJson: Record<string, unknown> = {};

  if (appJsonText) {
    try {
      appJson = JSON.parse(appJsonText) as Record<string, unknown>;
    } catch {
      throw new Error('app.json ipo lakini JSON yake si sahihi.');
    }
  }

  if (packageJsonText) {
    try {
      packageJson = JSON.parse(packageJsonText) as Record<string, unknown>;
    } catch {
      throw new Error('package.json ipo lakini JSON yake si sahihi.');
    }
  }

  const processes: Record<string, string> = {};
  if (procfileText) {
    for (const line of procfileText.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
      if (match) {
        processes[match[1]] = match[2].trim();
      }
    }
  }

  const scripts = (packageJson.scripts || {}) as Record<string, string>;
  let runtime: 'nodejs' | 'python' | 'custom' | 'unknown' = 'unknown';

  if (packageJson.name || packageJson.scripts) {
    runtime = 'nodejs';
  } else if (requirementsText) {
    runtime = 'python';
  }

  if (Array.isArray(appJson.buildpacks) && appJson.buildpacks.length > 0) {
    runtime = 'custom';
  }

  const startCommand = processes.worker || processes.web || scripts.start || null;

  return {
    success: true,
    repository: {
      name: repository.name,
      full_name: repository.full_name,
      description: repository.description || '',
      branch,
      url: github.url,
      html_url: repository.html_url,
      private: repository.private,
    },
    app: {
      name: typeof appJson.name === 'string' && appJson.name ? appJson.name : repository.name,
      description:
        typeof appJson.description === 'string' && appJson.description
          ? appJson.description
          : repository.description || '',
      runtime,
      env: parseAppJsonEnv(appJson),
      buildpacks: Array.isArray(appJson.buildpacks)
        ? (appJson.buildpacks as Array<{ url?: string } | string>)
        : [],
      formation:
        appJson.formation && typeof appJson.formation === 'object' && !Array.isArray(appJson.formation)
          ? (appJson.formation as Record<string, { quantity?: number; size?: string }>)
          : {},
      processes,
      startCommand,
      hasAppJson: Boolean(appJsonText),
      hasPackageJson: Boolean(packageJsonText),
      hasProcfile: Boolean(procfileText),
    },
  };
}

/* =========================================================
   TEMP SOURCE DOWNLOAD & CLEAN TARBALL REPACK
========================================================= */

async function prepareGithubSource(
  owner: string,
  repo: string,
  branch: string,
): Promise<{ file: string; cleanup: () => Promise<void> }> {
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mini-heroku-'));
  const archivePath = path.join(tempDir, 'github.tar.gz');
  const outputPath = path.join(tempDir, 'source.tar.gz');
  const extractDir = path.join(tempDir, 'extract');

  try {
    const archiveUrl =
      `https://api.github.com/repos/` +
      `${encodeURIComponent(owner)}/` +
      `${encodeURIComponent(repo)}/tarball/` +
      `${encodeURIComponent(branch)}`;

    const response = await fetch(archiveUrl, {
      headers: {
        'User-Agent': 'mini-heroku',
        Accept: 'application/vnd.github+json',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(120000),
    });

    if (!response.ok) {
      throw new Error(`GitHub source download failed: ${response.status}`);
    }

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (contentLength > MAX_GITHUB_TARBALL_BYTES) {
      throw new Error('GitHub repository archive ni kubwa mno (max 40 MB).');
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) {
      throw new Error('GitHub repository archive iko empty.');
    }
    if (buffer.length > MAX_GITHUB_TARBALL_BYTES) {
      throw new Error('GitHub repository archive ni kubwa mno (max 40 MB).');
    }

    await fs.promises.writeFile(archivePath, buffer);
    await fs.promises.mkdir(extractDir, { recursive: true });

    await execFileAsync('tar', [
      '-xzf',
      archivePath,
      '-C',
      extractDir,
      '--no-same-owner',
      '--no-same-permissions',
    ]);

    const entries = await fs.promises.readdir(extractDir, { withFileTypes: true });
    if (!entries.length) {
      throw new Error('Hakuna files zilizopatikana kwenye repository.');
    }

    let rootDir = extractDir;
    if (entries.length === 1 && entries[0].isDirectory()) {
      rootDir = path.join(extractDir, entries[0].name);
    }

    await execFileAsync('tar', ['-czf', outputPath, '-C', rootDir, '.']);

    return {
      file: outputPath,
      cleanup: async () => {
        await fs.promises.rm(tempDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}

/* =========================================================
   HEROKU APP, CONFIG VARS, SOURCES, BUILDS & FORMATION
========================================================= */

async function createHerokuApp(name: string): Promise<{ id: string; name: string; web_url?: string }> {
  const team = getHerokuTeam();
  const region = getDefaultRegion();

  if (team) {
    return herokuRequest<{ id: string; name: string; web_url?: string }>('/teams/apps', {
      method: 'POST',
      body: JSON.stringify({
        name,
        team,
        region,
      }),
    });
  }

  return herokuRequest<{ id: string; name: string; web_url?: string }>('/apps', {
    method: 'POST',
    body: JSON.stringify({
      name,
      region,
    }),
  });
}

export async function getConfigVars(appName: string): Promise<Record<string, string>> {
  if (!appName || appName.startsWith('sandbox-') || appName.startsWith('pending-')) {
    return {};
  }
  const result = await herokuRequest<Record<string, string | null>>(
    `/apps/${encodeURIComponent(appName)}/config-vars`,
    {
      method: 'GET',
      signal: AbortSignal.timeout(15000),
    },
  );
  const clean: Record<string, string> = {};
  if (result && typeof result === 'object') {
    for (const [key, value] of Object.entries(result)) {
      if (value !== undefined && value !== null) {
        clean[key] = String(value);
      }
    }
  }
  return clean;
}

export async function updateConfigVars(
  appName: string,
  values: Record<string, string | null>,
): Promise<Record<string, string>> {
  if (!values || typeof values !== 'object') return {};
  const payload: Record<string, string | null> = {};

  for (const [key, value] of Object.entries(values)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (value === null) {
      payload[key] = null;
    } else if (value !== undefined) {
      const normalized = String(value).replace(/\0/g, '').trim();
      if (normalized !== '') {
        payload[key] = normalized;
      }
    }
  }

  if (!Object.keys(payload).length) {
    return getConfigVars(appName);
  }

  const result = await herokuRequest<Record<string, string | null>>(
    `/apps/${encodeURIComponent(appName)}/config-vars`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    },
  );

  const clean: Record<string, string> = {};
  if (result && typeof result === 'object') {
    for (const [key, value] of Object.entries(result)) {
      if (value !== undefined && value !== null) {
        clean[key] = String(value);
      }
    }
  }
  return clean;
}

async function setConfigVars(appName: string, values: Record<string, string>) {
  if (!values || typeof values !== 'object') return {};
  const clean: Record<string, string> = {};

  for (const [key, value] of Object.entries(values)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (value !== undefined && value !== null) {
      const normalized = String(value).replace(/\0/g, '').trim();
      if (normalized !== '') {
        clean[key] = normalized;
      }
    }
  }

  if (!Object.keys(clean).length) return {};

  return updateConfigVars(appName, clean);
}

async function createSource(): Promise<{ source_blob: { put_url: string; get_url: string } }> {
  return herokuRequest<{ source_blob: { put_url: string; get_url: string } }>('/sources', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

async function uploadSourceBuffer(putUrl: string, fileBuffer: Buffer): Promise<boolean> {
  // Keep the signed S3 upload URL free from additional headers.
  const response = await fetch(putUrl, {
    method: 'PUT',
    body: new Uint8Array(fileBuffer),
    signal: AbortSignal.timeout(120000),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Heroku source upload failed: ${text.slice(0, 260)}`);
  }

  return true;
}

async function uploadSource(putUrl: string, filePath: string): Promise<boolean> {
  const fileBuffer = await fs.promises.readFile(filePath);
  return uploadSourceBuffer(putUrl, fileBuffer);
}

function normalizeBuildpacks(
  buildpacks: Array<{ url?: string } | string>,
  runtime: RepositoryAnalysis['app']['runtime'],
): Array<{ url: string }> {
  if (Array.isArray(buildpacks) && buildpacks.length > 0) {
    return buildpacks
      .map((item) => {
        let url = typeof item === 'string' ? item : item?.url;
        if (!url) return null;
        if (url === 'heroku/nodejs') {
          url = 'https://buildpack-registry.s3.amazonaws.com/buildpacks/heroku/nodejs.tgz';
        } else if (url === 'heroku/python') {
          url = 'https://buildpack-registry.s3.amazonaws.com/buildpacks/heroku/python.tgz';
        }
        return { url };
      })
      .filter((x): x is { url: string } => x !== null);
  }

  if (runtime === 'nodejs') {
    return [
      { url: 'https://buildpack-registry.s3.amazonaws.com/buildpacks/heroku/nodejs.tgz' },
    ];
  }

  if (runtime === 'python') {
    return [
      { url: 'https://buildpack-registry.s3.amazonaws.com/buildpacks/heroku/python.tgz' },
    ];
  }

  return [];
}

async function createBuild(
  appName: string,
  sourceGetUrl: string,
  version: string,
  buildpacks: Array<{ url: string }>,
): Promise<{ id: string; status: string; output_stream_url?: string }> {
  const body: Record<string, unknown> = {
    source_blob: {
      url: sourceGetUrl,
      version,
    },
  };
  if (Array.isArray(buildpacks) && buildpacks.length > 0) {
    body.buildpacks = buildpacks;
  }

  return herokuRequest<{ id: string; status: string; output_stream_url?: string }>(
    `/apps/${encodeURIComponent(appName)}/builds`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

/* =========================================================
   JOB LOGS & SSE STREAMING
========================================================= */

export function addJobLog(job: DeploymentJob, message: string): void {
  const text = String(message);
  const lines = text.split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    job.logs.push(line);
  }
  if (job.logs.length > 400) {
    job.logs.splice(0, job.logs.length - 400);
  }
  job.updatedAt = Date.now();

  const payload = JSON.stringify({
    type: 'log',
    status: job.status,
    message: text,
    data: text,
  });

  for (const client of job.clients) {
    try {
      client.write(`data: ${payload}\n\n`);
    } catch {
      job.clients.delete(client);
    }
  }
}

function broadcastPhase(job: DeploymentJob): void {
  const payload = JSON.stringify({
    type: 'status',
    status: job.status,
    appName: job.appName,
  });
  for (const client of job.clients) {
    try {
      client.write(`data: ${payload}\n\n`);
    } catch {
      job.clients.delete(client);
    }
  }
}

async function streamBuildLogs(job: DeploymentJob, outputUrl: string): Promise<void> {
  try {
    const response = await fetch(outputUrl, {
      signal: AbortSignal.timeout(180000),
    });

    if (!response.ok || !response.body) {
      addJobLog(job, '[Mini Heroku] Build log stream haikupatikana.');
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      if (chunk) addJobLog(job, chunk);
    }
  } catch (error) {
    addJobLog(job, `[Mini Heroku] Log stream: ${error instanceof Error ? error.message : 'ended'}`);
  }
}

function buildFormation(appData: RepositoryAnalysis['app']): Array<{ type: string; quantity: number; size: string }> {
  const formation = appData.formation || {};
  const processes = appData.processes || {};
  const updates: Array<{ type: string; quantity: number; size: string }> = [];

  for (const [type, config] of Object.entries(formation)) {
    if (!config || typeof config !== 'object') continue;
    updates.push({
      type,
      quantity: Number.isInteger(config.quantity) ? Number(config.quantity) : 1,
      size: config.size || 'basic',
    });
  }

  if (!updates.length) {
    if (processes.worker) {
      updates.push({ type: 'worker', quantity: 1, size: 'basic' });
    } else if (processes.web) {
      updates.push({ type: 'web', quantity: 1, size: 'basic' });
    }
  }

  return updates;
}

async function applyFormation(appName: string, appData: RepositoryAnalysis['app']) {
  const updates = buildFormation(appData);
  if (!updates.length) return null;

  return herokuRequest(`/apps/${encodeURIComponent(appName)}/formation`, {
    method: 'PATCH',
    body: JSON.stringify({ updates }),
  });
}

export async function deleteHerokuApp(appNameOrId: string): Promise<Record<string, unknown> | void> {
  if (!appNameOrId) return;
  return herokuRequest(`/apps/${encodeURIComponent(appNameOrId)}`, { method: 'DELETE' });
}

/* =========================================================
   MAIN DEPLOYMENT WORKER (from SILA / Mini Heroku Engine)
========================================================= */

export async function runDeployment(
  job: DeploymentJob,
  repoUrl: string,
  envValues: Record<string, string> = {},
  requestedAppName = '',
  options?: {
    sourceType?: 'github' | 'upload';
    uploadedArchiveBuffer?: Buffer;
    uploadedFileName?: string;
    onUpdate?: (job: DeploymentJob) => void;
  },
): Promise<void> {
  let sourceCleanup: (() => Promise<void>) | null = null;
  const sourceType = options?.sourceType === 'upload' ? 'upload' : 'github';

  try {
    let analysis: RepositoryAnalysis | null = null;
    if (sourceType === 'github') {
      job.status = 'analyzing';
      broadcastPhase(job);
      addJobLog(job, '[Mini Heroku] Analyzing repository...');

      analysis = await analyzeRepository(repoUrl);
      job.analysis = analysis;

      addJobLog(job, `[Mini Heroku] Repository: ${analysis.repository.full_name}`);
      addJobLog(job, `[Mini Heroku] Branch: ${analysis.repository.branch}`);

      const missing = analysis.app.env.filter((item) => {
        if (!item.required) return false;
        const submitted = envValues?.[item.key];
        const defaultValue = item.value;
        return !String(submitted ?? '').trim() && !String(defaultValue ?? '').trim();
      });

      if (missing.length) {
        throw new Error(
          `Environment variables missing: ${missing.map((item) => item.key).join(', ')}`,
        );
      }
    } else {
      job.status = 'analyzing';
      broadcastPhase(job);
      addJobLog(job, `[Mini Heroku] Preparing uploaded package: ${options?.uploadedFileName || 'bundle'}...`);
    }

    const rawName =
      requestedAppName || analysis?.app.name || analysis?.repository.name || 'jamali-bot';

    let baseName = String(rawName)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 23);
    if (!baseName) baseName = 'jamali-bot';

    // Always append unique random suffix to avoid Heroku app-name collisions.
    const appName = `${baseName}-${crypto.randomBytes(3).toString('hex')}`;
    job.appName = appName;

    job.status = 'creating_app';
    broadcastPhase(job);
    const team = getHerokuTeam();
    addJobLog(
      job,
      team
        ? `[Mini Heroku] Creating Heroku Team (${team}) app: ${appName}`
        : `[Mini Heroku] Creating Heroku app: ${appName}`,
    );

    const herokuApp = await createHerokuApp(appName);
    job.appName = herokuApp.name || appName;
    job.appId = herokuApp.id || appName;
    options?.onUpdate?.(job);
    addJobLog(job, `[Mini Heroku] Heroku app created: ${job.appName}`);

    const configVars: Record<string, string> = {};
    if (analysis) {
      for (const item of analysis.app.env) {
        const submitted = envValues?.[item.key];
        if (submitted !== undefined && submitted !== null && String(submitted).trim()) {
          configVars[item.key] = String(submitted);
        } else if (item.value !== undefined && item.value !== null && String(item.value).trim()) {
          configVars[item.key] = String(item.value);
        }
      }
    }

    for (const [key, value] of Object.entries(envValues || {})) {
      if (
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) &&
        value !== undefined &&
        value !== null &&
        String(value).trim() !== ''
      ) {
        configVars[key] = String(value);
      }
    }

    if (Object.keys(configVars).length) {
      addJobLog(job, `[Mini Heroku] Setting ${Object.keys(configVars).length} config var(s)...`);
      await setConfigVars(job.appName, configVars);
    }

    job.status = 'preparing_source';
    broadcastPhase(job);

    let sourceVersion = 'upload';
    let sourceFilePath: string | null = null;
    let sourceBuffer: Buffer | null = null;

    if (sourceType === 'github' && analysis) {
      addJobLog(job, '[Mini Heroku] Downloading GitHub source...');
      const github = parseGithubUrl(repoUrl);
      const sourcePackage = await prepareGithubSource(
        github.owner,
        github.repo,
        analysis.repository.branch,
      );
      sourceCleanup = sourcePackage.cleanup;
      sourceFilePath = sourcePackage.file;
      sourceVersion = analysis.repository.branch;
      addJobLog(job, '[Mini Heroku] Source archive prepared.');
    } else if (options?.uploadedArchiveBuffer) {
      sourceBuffer = options.uploadedArchiveBuffer;
      sourceVersion = `upload-${crypto.randomBytes(3).toString('hex')}`;
      addJobLog(job, '[Mini Heroku] Upload bundle ready.');
    } else {
      throw new Error('Hakuna source code iliyopatikana ya ku-deploy.');
    }

    job.status = 'uploading';
    broadcastPhase(job);
    const source = await createSource();
    addJobLog(job, '[Mini Heroku] Uploading source to Heroku...');

    if (sourceFilePath) {
      await uploadSource(source.source_blob.put_url, sourceFilePath);
    } else if (sourceBuffer) {
      await uploadSourceBuffer(source.source_blob.put_url, sourceBuffer);
    }
    addJobLog(job, '[Mini Heroku] Source uploaded.');

    job.status = 'building';
    broadcastPhase(job);

    const buildpacks = analysis
      ? normalizeBuildpacks(analysis.app.buildpacks, analysis.app.runtime)
      : normalizeBuildpacks([], 'nodejs');

    addJobLog(job, '[Mini Heroku] Starting Heroku build...');
    const build = await createBuild(
      job.appName,
      source.source_blob.get_url,
      sourceVersion,
      buildpacks,
    );

    job.buildId = build.id;
    options?.onUpdate?.(job);
    addJobLog(job, `[Mini Heroku] Build started: ${build.id}`);

    if (build.output_stream_url) {
      // Stream build logs live while polling status below.
      void streamBuildLogs(job, build.output_stream_url);
    }

    let finalBuild: { id: string; status: string; output_stream_url?: string } = build;
    let attempts = 0;

    while (['pending', 'queued'].includes(finalBuild.status) && attempts < 120) {
      await sleep(5000);
      attempts++;

      finalBuild = await herokuRequest<{ id: string; status: string; output_stream_url?: string }>(
        `/apps/${encodeURIComponent(job.appName)}/builds/${encodeURIComponent(build.id)}`,
      );
    }

    if (['pending', 'queued'].includes(finalBuild.status)) {
      throw new Error('Build imechukua muda mrefu sana. Angalia Heroku logs.');
    }

    if (finalBuild.status !== 'succeeded') {
      throw new Error(`Heroku build failed: ${finalBuild.status}`);
    }

    addJobLog(job, '[Mini Heroku] Build succeeded.');

    job.status = 'starting';
    broadcastPhase(job);

    if (analysis) {
      const formation = await applyFormation(job.appName, analysis.app);
      if (formation) {
        addJobLog(job, '[Mini Heroku] Dyno formation configured.');
      } else {
        addJobLog(
          job,
          '[Mini Heroku] Hakuna process ya web/worker iliyopatikana kwenye app.json au Procfile.',
        );
      }
    } else {
      const autoStartLog = await ensureHerokuDynoRunning(job.appName);
      if (autoStartLog) addJobLog(job, autoStartLog);
    }

    job.status = 'success';
    job.result = {
      app: herokuApp as unknown as Record<string, unknown>,
      appName: job.appName,
      appId: job.appId || job.appName,
      buildId: build.id,
      url: herokuApp.web_url || `https://${job.appName}.herokuapp.com`,
      build: finalBuild as unknown as Record<string, unknown>,
    };

    addJobLog(job, `[Mini Heroku] DEPLOYMENT SUCCESS: ${job.appName}`);
  } catch (error) {
    job.status = 'failed';
    job.error = error instanceof Error ? error.message : 'Deployment failed';
    addJobLog(job, `[Mini Heroku] DEPLOYMENT FAILED: ${job.error}`);

    // Clean up only the app created by this deployment job.
    if (job.appName) {
      try {
        addJobLog(job, `[Mini Heroku] Removing failed app: ${job.appName}`);
        await deleteHerokuApp(job.appName);
        addJobLog(job, '[Mini Heroku] Failed app removed.');
      } catch (cleanupError) {
        addJobLog(
          job,
          `[Mini Heroku] Cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : 'unknown'}`,
        );
      }
    }
  } finally {
    if (sourceCleanup) {
      try {
        await sourceCleanup();
      } catch {
        // Ignore temp cleanup failures.
      }
    }

    const completePayload = JSON.stringify({
      type: 'complete',
      status: job.status,
      error: job.error || null,
      result: job.result
        ? {
            appName: job.result.appName,
            url: job.result.url,
          }
        : null,
    });

    for (const client of job.clients) {
      try {
        client.write(`data: ${completePayload}\n\n`);
        client.end();
      } catch {
        // Client already disconnected.
      }
    }
    job.clients.clear();
  }
}

/* =========================================================
   BOT RUNTIME CONTROL & LOGS
========================================================= */

export async function controlHerokuApp(
  herokuAppIdOrName: string,
  action: 'start' | 'stop' | 'restart' | 'delete',
): Promise<{ ok: boolean; logLine: string }> {
  const apiKey = getHerokuApiKey();
  const ts = new Date().toISOString();
  if (!apiKey || !herokuAppIdOrName || herokuAppIdOrName.startsWith('sandbox-')) {
    return {
      ok: action === 'delete',
      logLine: `[${ts}] Heroku app '${herokuAppIdOrName}' haipo au API key haijawekwa.`,
    };
  }

  try {
    if (action === 'delete') {
      await deleteHerokuApp(herokuAppIdOrName);
      return {
        ok: true,
        logLine: `[${ts}] Heroku app deleted: ${herokuAppIdOrName}`,
      };
    }
    if (action === 'restart') {
      await herokuRequest(`/apps/${encodeURIComponent(herokuAppIdOrName)}/dynos`, {
        method: 'DELETE',
      });
      return {
        ok: true,
        logLine: `[${ts}] Heroku dynos restarted: ${herokuAppIdOrName}`,
      };
    }

    const quantity = action === 'start' ? 1 : 0;
    try {
      await herokuRequest(`/apps/${encodeURIComponent(herokuAppIdOrName)}/formation/worker`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      return {
        ok: true,
        logLine: `[${ts}] Heroku worker dyno scale -> ${quantity}`,
      };
    } catch (workerErr) {
      const msg = workerErr instanceof Error ? workerErr.message : '';
      if (msg.includes('(404)')) {
        await herokuRequest(`/apps/${encodeURIComponent(herokuAppIdOrName)}/formation/web`, {
          method: 'PATCH',
          body: JSON.stringify({ quantity }),
        });
        return {
          ok: true,
          logLine: `[${ts}] Heroku web dyno scale -> ${quantity}`,
        };
      }
      throw workerErr;
    }
  } catch (err) {
    return {
      ok: false,
      logLine: `[${ts}] Heroku control error: ${err instanceof Error ? err.message : 'Request failed'}`,
    };
  }
}

export async function ensureHerokuDynoRunning(herokuAppIdOrName: string): Promise<string | null> {
  const apiKey = getHerokuApiKey();
  const ts = new Date().toISOString();
  if (!apiKey || !herokuAppIdOrName || herokuAppIdOrName.startsWith('sandbox-')) {
    return null;
  }
  try {
    const formations = await herokuRequest<Array<{ type?: string; quantity?: number }>>(
      `/apps/${encodeURIComponent(herokuAppIdOrName)}/formation`,
      { signal: AbortSignal.timeout(7000) },
    );
    if (!Array.isArray(formations) || formations.length === 0) return null;

    if (formations.some((f) => (f.quantity || 0) > 0)) return null;

    const target =
      formations.find((f) => f.type === 'worker') ||
      formations.find((f) => f.type === 'web') ||
      formations[0];
    if (!target?.type) return null;

    await herokuRequest(
      `/apps/${encodeURIComponent(herokuAppIdOrName)}/formation/${encodeURIComponent(target.type)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ quantity: 1 }),
        signal: AbortSignal.timeout(7000),
      },
    );
    return `[${ts}] Auto-started Heroku '${target.type}' dyno (quantity: 1)`;
  } catch (err) {
    return `[${ts}] Dyno scale notice: ${err instanceof Error ? err.message : 'failed'}`;
  }
}

export async function fetchHerokuLogs(herokuAppIdOrName: string): Promise<string | null> {
  const apiKey = getHerokuApiKey();
  if (!apiKey || !herokuAppIdOrName || herokuAppIdOrName.startsWith('sandbox-')) {
    return null;
  }
  try {
    const session = await herokuRequest<{ logplex_url?: string }>(
      `/apps/${encodeURIComponent(herokuAppIdOrName)}/log-sessions`,
      {
        method: 'POST',
        body: JSON.stringify({ lines: 100, tail: false }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!session.logplex_url) return null;
    const logRes = await fetch(session.logplex_url, { signal: AbortSignal.timeout(10000) });
    if (!logRes.ok) return null;
    return await logRes.text();
  } catch {
    return null;
  }
}
