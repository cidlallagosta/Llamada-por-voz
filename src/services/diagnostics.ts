export const APP_VERSION = '1.2.0';

const SETTINGS_KEY = 'llamada_por_voz_settings_v1';
const ERROR_LOGS_KEY = 'llamada_por_voz_error_logs_v1';
const MAX_LOGS = 50;

export interface AppSettings {
  autoCheckUpdates: boolean;
  errorCollectionEnabled: boolean;
  autoSendEnabled: boolean;
  githubRepo: string; // e.g. "usuario/repositorio" (validated, never contains secrets/tokens)
  lastUpdateCheckAt: number | null;
}

export interface DiagnosticErrorLog {
  id: string;
  timestamp: number;
  source: 'runtime' | 'promise' | 'api' | 'manual';
  message: string;
  stack?: string;
  context?: string;
  appVersion: string;
  userAgent: string;
  sentToGitHub?: boolean;
}

const DEFAULT_SETTINGS: AppSettings = {
  autoCheckUpdates: true,
  errorCollectionEnabled: true,
  autoSendEnabled: false,
  githubRepo: '',
  lastUpdateCheckAt: null,
};

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      autoCheckUpdates:
        typeof parsed.autoCheckUpdates === 'boolean'
          ? parsed.autoCheckUpdates
          : DEFAULT_SETTINGS.autoCheckUpdates,
      errorCollectionEnabled:
        typeof parsed.errorCollectionEnabled === 'boolean'
          ? parsed.errorCollectionEnabled
          : DEFAULT_SETTINGS.errorCollectionEnabled,
      autoSendEnabled:
        typeof parsed.autoSendEnabled === 'boolean'
          ? parsed.autoSendEnabled
          : DEFAULT_SETTINGS.autoSendEnabled,
      githubRepo: typeof parsed.githubRepo === 'string' ? parsed.githubRepo : '',
      lastUpdateCheckAt:
        typeof parsed.lastUpdateCheckAt === 'number' ? parsed.lastUpdateCheckAt : null,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function normalizeGithubRepo(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Accept either "owner/repo" or "https://github.com/owner/repo"
  const withoutHost = trimmed
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = withoutHost.split('/');
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  const validSegment = /^[A-Za-z0-9._-]+$/;
  if (!validSegment.test(owner) || !validSegment.test(repo)) return null;
  return `${owner}/${repo}`;
}

export function loadErrorLogs(): DiagnosticErrorLog[] {
  try {
    const raw = localStorage.getItem(ERROR_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveErrorLogs(logs: DiagnosticErrorLog[]): void {
  try {
    localStorage.setItem(ERROR_LOGS_KEY, JSON.stringify(logs.slice(0, MAX_LOGS)));
  } catch {
    // Ignore quota errors
  }
}

export function clearErrorLogs(): void {
  try {
    localStorage.removeItem(ERROR_LOGS_KEY);
  } catch {
    // Ignore
  }
}

export function recordErrorLog(
  source: DiagnosticErrorLog['source'],
  message: string,
  stack?: string,
  context?: string
): DiagnosticErrorLog[] {
  const settings = loadAppSettings();
  if (!settings.errorCollectionEnabled && source !== 'manual') {
    return loadErrorLogs();
  }

  const entry: DiagnosticErrorLog = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
    source,
    message: message.slice(0, 600),
    stack: stack?.slice(0, 1200),
    context: context?.slice(0, 200),
    appVersion: APP_VERSION,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 180) : '',
    sentToGitHub: false,
  };

  const next = [entry, ...loadErrorLogs()].slice(0, MAX_LOGS);
  saveErrorLogs(next);
  return next;
}

export function markLogsAsSent(): DiagnosticErrorLog[] {
  const next = loadErrorLogs().map((item) => ({ ...item, sentToGitHub: true }));
  saveErrorLogs(next);
  return next;
}

export function getDeviceModelSummary(): string {
  if (typeof navigator === 'undefined') return 'Dispositivo desconocido';
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean; brands?: Array<{ brand: string; version: string }> };
  };
  const ua = navigator.userAgent || '';
  const androidMatch = ua.match(/Android\s+([\d.]+)(?:;\s*([^;)]+))?/i);
  if (androidMatch) {
    const version = androidMatch[1];
    const model = androidMatch[2]?.replace(/\s*Build\/.*$/i, '').trim();
    return model ? `${model} (Android ${version})` : `Android ${version}`;
  }
  const iosMatch = ua.match(/(iPhone|iPad|iPod).*?OS\s+([\d_]+)/i);
  if (iosMatch) {
    return `${iosMatch[1]} (iOS ${iosMatch[2].replace(/_/g, '.')})`;
  }
  const platform = nav.userAgentData?.platform || navigator.platform || 'Escritorio';
  const uaShort = ua.length > 90 ? `${ua.slice(0, 90)}...` : ua;
  return uaShort ? `${platform} — ${uaShort}` : platform;
}

export interface FeedbackReportPackage {
  appVersion: string;
  deviceModel: string;
  userDescription: string;
  logsIncludedCount: number;
  title: string;
  bodyMarkdown: string;
  aiPromptText: string;
  githubUrl: string;
  hasLinkedRepo: boolean;
}

export function buildFeedbackReport(
  userDescription: string,
  logs: DiagnosticErrorLog[],
  repoInput: string
): FeedbackReportPackage {
  const cleanDescription = userDescription.trim() || 'Sin descripción adicional';
  const deviceModel = getDeviceModelSummary();
  const recentLogs = logs.slice(0, 8);
  const dateStr = new Date().toLocaleString('es-ES');

  const logsBlock =
    recentLogs.length === 0
      ? 'No se han registrado errores internos recientes.'
      : recentLogs
          .map((log, idx) => {
            const dt = new Date(log.timestamp).toLocaleString('es-ES');
            const lines = [
              `${idx + 1}. [${log.source}] (${dt}) ${log.message}`,
              log.context ? `   Contexto: ${log.context}` : '',
              log.stack ? `   Traza:\n   ${log.stack.slice(0, 350).replace(/\n/g, '\n   ')}` : '',
            ].filter(Boolean);
            return lines.join('\n');
          })
          .join('\n\n');

  const titleSnippet = cleanDescription.replace(/\s+/g, ' ').slice(0, 68);
  const title = `[Llamada por voz v${APP_VERSION}] ${titleSnippet}`;

  const bodyMarkdown = [
    `## Reporte de fallo o mejora — Llamada por voz`,
    `- **Versión de la app:** ${APP_VERSION}`,
    `- **Dispositivo:** ${deviceModel}`,
    `- **Fecha:** ${dateStr}`,
    '',
    `### Descripción del usuario`,
    cleanDescription,
    '',
    `### Últimos errores internos (logs)`,
    '```text',
    logsBlock,
    '```',
  ].join('\n');

  const aiPromptText = [
    `Actúa como desarrollador senior y analiza el siguiente fallo o mejora reportado en la aplicación "Llamada por voz".`,
    `Identifica la causa probable y propón la corrección exacta en el código.`,
    '',
    `--- DATOS TÉCNICOS ---`,
    `App: Llamada por voz`,
    `Versión: ${APP_VERSION}`,
    `Dispositivo: ${deviceModel}`,
    `Fecha: ${dateStr}`,
    '',
    `--- QUÉ HA PASADO (usuario) ---`,
    cleanDescription,
    '',
    `--- ÚLTIMOS ERRORES INTERNOS (logs: ${recentLogs.length}) ---`,
    logsBlock,
  ].join('\n');

  const normalizedRepo = normalizeGithubRepo(repoInput);
  const compactBody = bodyMarkdown.slice(0, 3500);
  const params = new URLSearchParams({
    title,
    body: compactBody,
  });

  const githubUrl = normalizedRepo
    ? `https://github.com/${normalizedRepo}/issues/new?${params.toString()}`
    : `https://github.com/?${params.toString()}`;

  return {
    appVersion: APP_VERSION,
    deviceModel,
    userDescription: cleanDescription,
    logsIncludedCount: recentLogs.length,
    title,
    bodyMarkdown,
    aiPromptText,
    githubUrl,
    hasLinkedRepo: Boolean(normalizedRepo),
  };
}

export function buildDiagnosticReportMarkdown(logs: DiagnosticErrorLog[]): string {
  const header = [
    `## Informe de fallos — Llamada por voz (v${APP_VERSION})`,
    `- Fecha: ${new Date().toLocaleString('es-ES')}`,
    `- Dispositivo: ${getDeviceModelSummary()}`,
    `- Total de registros: ${logs.length}`,
    '',
  ];

  if (logs.length === 0) {
    return [...header, 'No se han registrado errores en esta sesión.'].join('\n');
  }

  const items = logs.slice(0, 10).map((log, idx) => {
    const dt = new Date(log.timestamp).toLocaleString('es-ES');
    const lines = [
      `### ${idx + 1}. [${log.source}] ${log.message}`,
      `- Momento: ${dt}`,
      log.context ? `- Contexto: ${log.context}` : '',
      log.stack ? `\`\`\`\n${log.stack}\n\`\`\`` : '',
    ].filter(Boolean);
    return lines.join('\n');
  });

  return [...header, ...items].join('\n\n');
}

export function buildGithubIssueUrl(
  repoInput: string,
  logs: DiagnosticErrorLog[]
): string | null {
  const normalized = normalizeGithubRepo(repoInput);
  if (!normalized) return null;

  const title =
    logs.length > 0
      ? `[Llamada por voz v${APP_VERSION}] ${logs[0].message.slice(0, 72)}`
      : `[Llamada por voz v${APP_VERSION}] Informe de diagnóstico`;

  // Keep body compact so URL remains valid across all browsers
  const body = buildDiagnosticReportMarkdown(logs.slice(0, 5)).slice(0, 3500);
  const params = new URLSearchParams({
    title,
    body,
    labels: 'bug',
  });
  return `https://github.com/${normalized}/issues/new?${params.toString()}`;
}

export function downloadDiagnosticsJson(logs: DiagnosticErrorLog[]): void {
  const payload = {
    app: 'Llamada por voz',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    logs,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `llamada-por-voz-errores-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function checkForServiceWorkerUpdate(): Promise<{
  status: 'updated' | 'up-to-date' | 'unsupported' | 'error';
  message: string;
}> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      status: 'unsupported',
      message: 'Este navegador no admite actualizaciones automáticas de aplicación web.',
    };
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      return {
        status: 'up-to-date',
        message: `Tienes la versión más reciente disponible (v${APP_VERSION}).`,
      };
    }

    await registration.update();

    if (registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      return {
        status: 'updated',
        message: 'Se encontró una actualización y se está aplicando.',
      };
    }

    if (registration.installing) {
      return {
        status: 'updated',
        message: 'Descargando una nueva versión de la aplicación...',
      };
    }

    return {
      status: 'up-to-date',
      message: `La aplicación está actualizada (v${APP_VERSION}).`,
    };
  } catch (err) {
    recordErrorLog(
      'api',
      'Error al comprobar actualizaciones',
      err instanceof Error ? err.stack : String(err),
      'checkForServiceWorkerUpdate'
    );
    return {
      status: 'error',
      message: 'No se pudo comprobar si hay actualizaciones. Verifica tu conexión.',
    };
  }
}
