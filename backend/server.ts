import crypto from 'crypto';
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import {
  db,
  addLog,
  addTerminalError,
  checkpointDatabase,
  createAgentSkillTask,
  deleteAgentSkillTask,
  findTelegramPendingLastTpGroupsToClose,
  formatSqlUtc,
  generateUniqueMatricule,
  getAccountDailyStats,
  getAgentSkillDocument,
  getGlobalProtectionSettings,
  getOrCreateTelegramSettingsRow,
  getPaymentProofsDir,
  getPlatformSettings,
  getTelegramChannelJournal,
  getTelegramChannelStatsMap,
  getTelegramMediaDir,
  getTelegramSettings,
  getTodayUtcDateString,
  getUserAccountUsage,
  isAccountDailyDrawdownLocked,
  isAccountDailyProfitLocked,
  isAccountDailyTradingBlocked,
  isSubscriptionCurrentlyActive,
  listAgentSkillTasks,
  listPaymentMethods,
  normalizeDailyDrawdownMode,
  parseSqlUtcMs,
  parseTpTargetsJson,
  recalculateAccountCounts,
  recordEquitySnapshot,
  recordSyncTombstone,
  resolveEffectiveDailyDrawdown,
  saveAgentSkillDocument,
  saveGlobalProtectionSettings,
  savePlatformSettings,
  syncAgentSkillMarkdownFile,
  updateAgentSkillTask,
  seedDemoEnvironment,
  serializeAccount,
  serializePaymentMethod,
  serializeProfile,
  serializeSubscription,
  serializeTelegramChannel,
  serializeTelegramFormat,
  serializeTelegramMessage,
  serializeTelegramSettings,
  serializeTelegramVisualExample,
  serializeUser,
  syncAccountDailyTrackingDate,
  syncAndGetUserSubscription,
  type DbUser,
  type SafeUser,
} from './src/db.ts';
import {
  decryptBridgeToken,
  decryptCredential,
  encryptBridgeToken,
  encryptCredential,
  generateOpaqueToken,
  hashBridgeToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from './src/crypto.ts';
import {
  flushSupabaseSyncNow,
  getSupabaseSyncStatus,
  initializeSupabasePersistence,
  installSupabaseWriteInterceptor,
  isBridgeStorageReady,
} from './src/supabaseSync.ts';
import {
  autoRestoreSnapshotsIfEmpty,
  exportPortableConfigBundle,
  getLocalConfigStatus,
  importConfigBundle,
  initLocalConfigSnapshots,
  inspectPortableConfigBundle,
  restoreFromLocalDiskSnapshot,
  scheduleLocalConfigSync,
  syncLocalConfigSnapshot,
} from './src/localConfigService.ts';
import {
  configureMysqlAutoSync,
  generateMysqlDumpSql,
  getMysqlSyncStatus,
  runMysqlBidirectionalSync,
  startMysqlSyncScheduler,
  stopMysqlSyncScheduler,
  testMysqlConnection,
} from './src/mysqlSyncService.ts';
import {
  DEFAULT_BYOK_BASE_URLS,
  DEFAULT_BYOK_MODELS,
  MAX_TELEGRAM_IMAGE_BYTES,
  buildEmptyInvalidSignal,
  buildTelegramPlannedOrders,
  computeSignalStructuralSignature,
  deriveFormatRulesFromParsed,
  detectImageBufferType,
  downloadPublicTelegramImage,
  downloadTelegramBotFile,
  extractBotPostMediaFileId,
  extractSignalLocallyFromText,
  fetchPublicTelegramChannelMessages,
  fetchTelegramBotUpdates,
  getParsedTpTargets,
  hashTelegramContent,
  isTelegramManagementNoiseText,
  normalizeChannelIdentifier,
  normalizeManualVisualExpectedSignal,
  normalizeTradingSymbol,
  parseTelegramImageSignalWithByok,
  parseTelegramSignalWithByok,
  parseTelegramSignalWithLocalParser,
  testByokConnection,
  testGeminiConnection,
  testTelegramBotToken,
  verifyLocalMatchWithGemini,
  type SignalFormatRules,
  type TelegramVisionFewShotExample,
} from './src/telegramService.ts';
import {
  disconnectPersonalTelegramClient,
  fetchPersonalTelegramChannelMessages,
  listPersonalTelegramDialogs,
  startPersonalTelegramLogin,
  verifyPersonalTelegramLogin,
} from './src/telegramMtproto.ts';
import { generateMql5EaCode, getBridgeChecklist } from './src/mql5Template.ts';
import {
  normalizeLocalIp,
  normalizePublicIp,
  normalizeRelayUrl,
  resolveSyncRoute,
} from './src/shared/ipValidator.ts';
import {
  buildCompactIpdaPayload,
  buildCompactIpdaTemplatePreview,
  formatCompactIpdaJson,
} from './src/shared/ipdaFormatter.ts';
import {
  generateLocalRelayScripts,
  generateWindowsLocalStartBat,
} from './src/localRelayTemplate.ts';
import {
  buildMasterZonePlannedOrders,
  buildTpLegs,
  calculateClientLot,
  computeFloatingPnL,
  getSymbolSpec,
  isBuyDirection,
  isPendingOrder,
  SYMBOL_SPECS,
  validateSignalPrices,
  type LotMode,
  type OrderType,
  type RiskBasis,
  type TpMode,
  type UserRole,
} from './src/shared/lotCalculator.ts';
import type {
  AccountJournalCurvePoint,
  AccountJournalData,
  AccountJournalNote,
  AccountJournalStats,
  BridgeDiagnosticEvent,
  BridgeTokenValidityMode,
  DailyProfitLimitAction,
  DailyProfitLimitMode,
  GlobalProtectionSettings,
  LanNetworkInfo,
  MarketPrice,
  MasterBeTriggerMode,
  MasterTrailingMode,
  PaymentMethod,
  PaymentMethodType,
  PaymentStatus,
  SignalExecutionSummary,
  SubscriberDirectoryItem,
  SubscriptionStatus,
  TelegramByokProvider,
  TelegramChannelLastTpPolicy,
  TelegramFormatSourceType,
  TelegramMediaKind,
  TelegramParseSource,
  TelegramParsedSignal,
  TelegramParsingPriority,
  TelegramPlannedOrderPreview,
  TelegramSignalContentMode,
  TelegramVisualExample,
  TelegramVisualExampleKind,
  TradeExecution,
} from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function getLocalLanInfo(port: number): LanNetworkInfo {
  const ifaces = os.networkInterfaces();
  const lanIps: string[] = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && info.address) {
        if (!lanIps.includes(info.address)) {
          lanIps.push(info.address);
        }
      }
    }
  }
  lanIps.sort((a, b) => {
    const score = (ip: string) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
    return score(a) - score(b) || a.localeCompare(b);
  });
  return {
    port,
    lanIps,
    lanUrls: lanIps.map((ip) => `http://${ip}:${port}`),
  };
}
const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const MT5_QUOTE_TTL_MS = 25_000;

const ALLOWED_MARKET_HOSTS = new Set([
  'biquote.io',
  'query1.finance.yahoo.com',
  'data-api.binance.vision',
]);

const onlineMarketPrices: Record<string, MarketPrice> = {};
for (const [sym, spec] of Object.entries(SYMBOL_SPECS)) {
  const halfSpread = (spec.spreadPips * spec.pipSize) / 2;
  onlineMarketPrices[sym] = {
    bid: Number((spec.defaultPrice - halfSpread).toFixed(spec.digits)),
    ask: Number((spec.defaultPrice + halfSpread).toFixed(spec.digits)),
    updatedAt: new Date().toISOString(),
    source: 'fallback',
  };
}

const tenantMt5Quotes = new Map<
  number,
  Record<string, { bid: number; ask: number; updatedAt: string; updatedAtMs: number }>
>();

const tenantMt5Symbols = new Map<number, string[]>();

function compactSymbolKey(sym: string): string {
  return String(sym || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function resolveSymbolForOwnerTerminal(
  ownerUserId: number | null | undefined,
  rawSymbol: string
): { canonical: string; brokerSymbol?: string } {
  const trimmed = String(rawSymbol || '').trim();
  const canonical = normalizeTradingSymbol(trimmed) || trimmed.toUpperCase();
  if (!ownerUserId || !canonical) return { canonical };

  const candidates = new Set<string>();
  const known = tenantMt5Symbols.get(ownerUserId);
  if (known) {
    for (const s of known) {
      if (s && s.trim()) candidates.add(s.trim());
    }
  }
  const mt5Map = tenantMt5Quotes.get(ownerUserId);
  if (mt5Map) {
    const nowMs = Date.now();
    for (const [sym, q] of Object.entries(mt5Map)) {
      if (nowMs - q.updatedAtMs <= MT5_QUOTE_TTL_MS && sym.trim()) {
        candidates.add(sym.trim());
      }
    }
  }
  if (candidates.size === 0) return { canonical };

  const upperCanon = canonical.toUpperCase();
  const compactCanon = compactSymbolKey(canonical);
  const compactCanonNoIdx =
    compactCanon.length > 7 && compactCanon.endsWith('INDEX')
      ? compactCanon.slice(0, -5)
      : compactCanon;

  // 1. Exact case-insensitive match
  for (const cand of candidates) {
    if (cand.toUpperCase() === upperCanon) {
      return { canonical, brokerSymbol: cand };
    }
  }
  // 2. Canonical / compact exact match
  for (const cand of candidates) {
    if (normalizeTradingSymbol(cand) === canonical || compactSymbolKey(cand) === compactCanon) {
      return { canonical, brokerSymbol: cand };
    }
  }
  // 3. Prefix / suffix match (e.g. "Volatility 75 Index.m" or "BOOM1000")
  for (const cand of candidates) {
    const compactCand = compactSymbolKey(cand);
    if (
      cand.toUpperCase().startsWith(upperCanon) ||
      (compactCanon.length >= 4 && compactCand.startsWith(compactCanon)) ||
      (compactCanonNoIdx.length >= 5 &&
        (compactCand === compactCanonNoIdx || compactCand.startsWith(compactCanonNoIdx)))
    ) {
      return { canonical, brokerSymbol: cand };
    }
  }

  return { canonical };
}

function getEffectiveMarketPrices(ownerUserId?: number | null): Record<string, MarketPrice> {
  const merged: Record<string, MarketPrice> = { ...onlineMarketPrices };
  if (ownerUserId) {
    const mt5Map = tenantMt5Quotes.get(ownerUserId);
    if (mt5Map) {
      const nowMs = Date.now();
      for (const [sym, q] of Object.entries(mt5Map)) {
        if (nowMs - q.updatedAtMs <= MT5_QUOTE_TTL_MS) {
          merged[sym] = {
            bid: q.bid,
            ask: q.ask,
            updatedAt: q.updatedAt,
            source: 'mt5',
          };
        }
      }
    }
  }
  return merged;
}

function getRealMarketQuoteForSymbol(
  symbol: string,
  ownerUserId?: number | null
): { bid: number; ask: number } | null {
  const rawUpper = symbol.trim().toUpperCase();
  const clean = normalizeTradingSymbol(symbol) || rawUpper;
  const prices = getEffectiveMarketPrices(ownerUserId);
  let entry = prices[clean] || prices[rawUpper];
  if (!entry) {
    const targetCompact = compactSymbolKey(clean);
    for (const [k, v] of Object.entries(prices)) {
      if (compactSymbolKey(k) === targetCompact || normalizeTradingSymbol(k) === clean) {
        entry = v;
        break;
      }
    }
  }
  if (!entry || (entry.source !== 'mt5' && entry.source !== 'online')) {
    return null;
  }
  if (!Number.isFinite(entry.bid) || !Number.isFinite(entry.ask) || entry.bid <= 0 || entry.ask <= 0) {
    return null;
  }
  return { bid: entry.bid, ask: entry.ask };
}

function getLivePrice(symbol: string, orderType: OrderType, ownerUserId?: number | null): number {
  const rawUpper = symbol.trim().toUpperCase();
  const clean = normalizeTradingSymbol(symbol) || rawUpper;
  const spec = getSymbolSpec(clean);
  const prices = getEffectiveMarketPrices(ownerUserId);
  let entry = prices[clean] || prices[rawUpper];
  if (!entry) {
    const targetCompact = compactSymbolKey(clean);
    for (const [k, v] of Object.entries(prices)) {
      if (compactSymbolKey(k) === targetCompact || normalizeTradingSymbol(k) === clean) {
        entry = v;
        break;
      }
    }
  }
  if (entry) {
    return isBuyDirection(orderType) ? entry.ask : entry.bid;
  }
  const halfSpread = (spec.spreadPips * spec.pipSize) / 2;
  onlineMarketPrices[clean] = {
    bid: Number((spec.defaultPrice - halfSpread).toFixed(spec.digits)),
    ask: Number((spec.defaultPrice + halfSpread).toFixed(spec.digits)),
    updatedAt: new Date().toISOString(),
    source: 'fallback',
  };
  return isBuyDirection(orderType) ? onlineMarketPrices[clean].ask : onlineMarketPrices[clean].bid;
}

function detectImageType(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function savePaymentProofBase64(rawInput: unknown): { filename: string } {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new Error('Image de capture invalide.');
  }
  const trimmed = rawInput.trim();
  const base64Part = trimmed.includes(',') ? trimmed.split(',').slice(1).join(',') : trimmed;
  const cleanB64 = base64Part.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
    throw new Error('Format base64 de capture invalide.');
  }
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0 || buf.length > MAX_PROOF_BYTES) {
    throw new Error('La capture d’écran doit faire moins de 5 Mo.');
  }
  const detected = detectImageType(buf);
  if (!detected) {
    throw new Error('Format image non autorisé. Utilisez PNG, JPG, WEBP ou GIF.');
  }
  const proofsDir = getPaymentProofsDir();
  const filename = `proof_${crypto.randomBytes(16).toString('hex')}.${detected.ext}`;
  const resolved = path.resolve(proofsDir, filename);
  if (!resolved.startsWith(proofsDir + path.sep)) {
    throw new Error('Chemin de stockage non autorisé.');
  }
  fs.writeFileSync(resolved, buf);
  return { filename };
}

function parseUploadedTelegramImageBase64(rawInput: unknown): {
  buffer: Buffer;
  mimeType: string;
  ext: string;
  sha256: string;
} {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    throw new Error('Image de capture invalide.');
  }
  const trimmed = rawInput.trim();
  const base64Part = trimmed.includes(',') ? trimmed.split(',').slice(1).join(',') : trimmed;
  const cleanB64 = base64Part.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
    throw new Error('Format base64 de l’image invalide.');
  }
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0 || buf.length > MAX_TELEGRAM_IMAGE_BYTES) {
    throw new Error('L’image envoyée doit faire moins de 5 Mo.');
  }
  const detected = detectImageBufferType(buf);
  if (!detected) {
    throw new Error('Format image non autorisé. Utilisez PNG, JPG, WEBP ou GIF.');
  }
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { buffer: buf, mimeType: detected.mime, ext: detected.ext, sha256 };
}

function saveTelegramMessageImageFile(
  ownerId: number,
  buf: Buffer,
  ext: string
): { relPath: string; sha256: string } {
  const mediaDir = getTelegramMediaDir();
  const cleanExt = /^[a-z0-9]{2,5}$/.test(ext) ? ext : 'jpg';
  const filename = `tg_${ownerId}_${crypto.randomBytes(12).toString('hex')}.${cleanExt}`;
  const resolved = path.resolve(mediaDir, filename);
  if (!resolved.startsWith(mediaDir + path.sep)) {
    throw new Error('Chemin de stockage média Telegram non autorisé.');
  }
  fs.writeFileSync(resolved, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { relPath: filename, sha256 };
}

function readStoredTelegramImage(relPath: string | null | undefined): {
  buffer: Buffer;
  mimeType: string;
} | null {
  if (!relPath || !relPath.trim()) return null;
  const mediaDir = getTelegramMediaDir();
  const safeName = path.basename(relPath.trim());
  const resolved = path.resolve(mediaDir, safeName);
  if (!resolved.startsWith(mediaDir + path.sep) || !fs.existsSync(resolved)) {
    return null;
  }
  const buffer = fs.readFileSync(resolved);
  const detected = detectImageBufferType(buffer);
  return {
    buffer,
    mimeType: detected?.mime || 'image/jpeg',
  };
}

function deletePaymentProofFile(filename: string | null | undefined) {
  if (!filename || !filename.trim()) return;
  const proofsDir = getPaymentProofsDir();
  const safeName = path.basename(filename.trim());
  const resolved = path.resolve(proofsDir, safeName);
  if (!resolved.startsWith(proofsDir + path.sep)) return;
  if (fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore cleanup error
    }
  }
}

// Live circular buffer of incoming MT5 EA HTTP bridge requests scoped by owner_user_id
const bridgeDiagnostics: BridgeDiagnosticEvent[] = [];
let bridgeDiagSeq = 1;

function recordBridgeDiagnostic(evt: Omit<BridgeDiagnosticEvent, 'id' | 'timestamp'>) {
  const now = new Date().toISOString();
  const top = bridgeDiagnostics[0];
  if (
    evt.method === 'GET' &&
    evt.path === '/api/bridge/commands' &&
    evt.status === 200 &&
    evt.detail.startsWith('0 commande') &&
    top?.path === '/api/bridge/commands' &&
    top?.status === 200 &&
    top?.login === evt.login &&
    top?.owner_user_id === evt.owner_user_id &&
    top?.detail.startsWith('0 commande')
  ) {
    top.timestamp = now;
    return;
  }

  bridgeDiagnostics.unshift({
    id: bridgeDiagSeq++,
    timestamp: now,
    ...evt,
  });
  if (bridgeDiagnostics.length > 150) {
    bridgeDiagnostics.length = 150;
  }
}

const app = express();
app.set('trust proxy', 1);

const RAW_CORS_ORIGINS = (process.env.CORS_ALLOWED_ORIGINS || '').trim();
const CORS_ALLOWED_ORIGINS = RAW_CORS_ORIGINS
  ? RAW_CORS_ORIGINS.split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  : [];

function isOriginAllowedForCors(originHeader: string | undefined, req: Request): boolean {
  if (!originHeader) return true;
  const normalized = originHeader.trim().replace(/\/+$/, '');
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  try {
    if (expectedHost && new URL(normalized).host === expectedHost) {
      return true;
    }
  } catch {
    return false;
  }
  if (CORS_ALLOWED_ORIGINS.includes('*')) return true;
  if (CORS_ALLOWED_ORIGINS.includes(normalized)) return true;
  for (const pattern of CORS_ALLOWED_ORIGINS) {
    if (pattern.startsWith('https://*.') || pattern.startsWith('http://*.')) {
      try {
        const parsed = new URL(normalized);
        const proto = pattern.slice(0, pattern.indexOf('://') + 3);
        const suffix = pattern.slice(pattern.indexOf('*.') + 1);
        if (`${parsed.protocol}//` === proto && parsed.hostname.endsWith(suffix)) {
          return true;
        }
      } catch {
        // ignore invalid origin
      }
    }
  }
  return false;
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && isOriginAllowedForCors(origin, req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-Bridge-Token, Accept'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method.toUpperCase() === 'OPTIONS') {
    res.status(origin && !isOriginAllowedForCors(origin, req) ? 403 : 204).end();
    return;
  }
  next();
});

app.get('/api/health', async (_req: Request, res: Response) => {
  let sqliteOk = false;
  let userCount = 0;
  let accountCount = 0;
  try {
    userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    accountCount = (db.prepare('SELECT COUNT(*) as c FROM mt5_accounts').get() as { c: number }).c;
    sqliteOk = true;
  } catch {
    sqliteOk = false;
  }
  const supa = getSupabaseSyncStatus();
  const isOk = sqliteOk;
  res.status(isOk ? 200 : 503).json({
    ok: isOk,
    runtime: 'node-express-render',
    db: supa.configured
      ? supa.reachable
        ? 'supabase-postgresql'
        : supa.hydrating
          ? 'supabase-hydrating'
          : 'supabase-degraded'
      : sqliteOk
        ? 'sqlite-ready'
        : 'sqlite-error',
    supabaseConfigured: supa.configured,
    supabaseReachable: supa.reachable,
    hydrated: supa.hydrated,
    hydrating: supa.hydrating,
    bridgeReady: isBridgeStorageReady(),
    pendingSyncTables: supa.pendingTables,
    lastHydratedAt: supa.lastHydratedAt,
    lastSyncAt: supa.lastSyncAt,
    ...(supa.lastError ? { supabaseError: supa.lastError } : {}),
    users: userCount,
    mt5Accounts: accountCount,
    timestamp: new Date().toISOString(),
  });
});

// Resilient raw-to-JSON parser for /api/bridge/* so MQL5 trailing '\0' bytes or charset quirks never trigger 400
app.use(
  '/api/bridge',
  express.raw({ type: '*/*', limit: '1mb' }),
  (req: Request, res: Response, next: NextFunction) => {
    if (Buffer.isBuffer(req.body)) {
      const cleaned = req.body.toString('utf8').replace(/\0+/g, '').trim();
      if (!cleaned) {
        req.body = {};
      } else {
        try {
          req.body = JSON.parse(cleaned);
        } catch {
          const rawHeader = req.header('X-Bridge-Token')?.trim() || null;
          recordBridgeDiagnostic({
            owner_user_id: null,
            method: req.method,
            path: req.originalUrl.split('?')[0],
            status: 400,
            accountLabel: null,
            login: null,
            tokenPrefix: rawHeader ? `${rawHeader.slice(0, 12)}••••` : null,
            detail: `JSON invalide reçu de MT5 : ${cleaned.slice(0, 120)}`,
          });
          res.status(400).json({ error: 'Payload JSON invalide reçu depuis l’EA MT5.' });
          return;
        }
      }
    }
    next();
  }
);

app.use(express.json({ limit: '10mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const authedSockets = new Map<WebSocket, SafeUser>();

function getFullStateSnapshot(ownerUserId: number, role?: UserRole) {
  const accounts = (
    db
      .prepare('SELECT * FROM mt5_accounts WHERE owner_user_id = ? ORDER BY role DESC, id ASC')
      .all(ownerUserId) as Record<string, unknown>[]
  ).map(serializeAccount);

  const rawSignals = db
    .prepare('SELECT * FROM signals WHERE owner_user_id = ? ORDER BY id DESC LIMIT 100')
    .all(ownerUserId) as Record<string, unknown>[];

  const signalIds = rawSignals.map((s) => Number(s.id));
  const tradesBySignal = new Map<number, Record<string, unknown>[]>();
  const cmdsBySignal = new Map<number, Record<string, unknown>[]>();

  if (signalIds.length > 0) {
    const placeholders = signalIds.map(() => '?').join(',');
    const sigTrades = db
      .prepare(`SELECT * FROM trade_executions WHERE signal_id IN (${placeholders})`)
      .all(...signalIds) as Record<string, unknown>[];
    for (const tr of sigTrades) {
      const sid = Number(tr.signal_id);
      const list = tradesBySignal.get(sid) || [];
      list.push(tr);
      tradesBySignal.set(sid, list);
    }

    const sigCmds = db
      .prepare(`SELECT * FROM bridge_commands WHERE signal_id IN (${placeholders}) ORDER BY id DESC`)
      .all(...signalIds) as Record<string, unknown>[];
    for (const cmd of sigCmds) {
      const sid = Number(cmd.signal_id);
      const list = cmdsBySignal.get(sid) || [];
      list.push(cmd);
      cmdsBySignal.set(sid, list);
    }
  }

  const signals = rawSignals.map((s) => {
    const sid = Number(s.id);
    const sTrades = tradesBySignal.get(sid) || [];
    const sCmds = cmdsBySignal.get(sid) || [];

    const openCount = sTrades.filter((t) => t.status === 'OPEN').length;
    const pendingCount = sTrades.filter((t) => t.status === 'PENDING').length;
    const closedCount = sTrades.filter((t) => t.status === 'CLOSED' || t.status === 'CANCELLED').length;
    const closingCount = sTrades.filter(
      (t) =>
        (t.status === 'OPEN' || t.status === 'PENDING') &&
        (t.pending_action === 'CLOSE' || t.pending_action === 'CANCEL')
    ).length;
    const rejectedTrades = sTrades.filter((t) => t.status === 'REJECTED');
    const verifiedCount = sTrades.filter(
      (t) => Boolean(t.execution_verified) && t.status !== 'REJECTED'
    ).length;

    const latestCmdByTrade = new Map<number, Record<string, unknown>>();
    for (const cmd of sCmds) {
      try {
        const payload = JSON.parse(String(cmd.payload || '{}')) as { tradeExecutionId?: number };
        const tid = Number(payload.tradeExecutionId || 0);
        if (tid > 0 && !latestCmdByTrade.has(tid)) {
          latestCmdByTrade.set(tid, cmd);
        }
      } catch {
        // ignore malformed payload
      }
    }

    let queuedCount = 0;
    let failedCmdCount = 0;
    let lastError: string | null = null;

    for (const tr of sTrades) {
      const tid = Number(tr.id);
      const cmd = latestCmdByTrade.get(tid);
      if (tr.status === 'REJECTED') {
        if (!lastError && tr.last_error) lastError = String(tr.last_error);
        continue;
      }
      if ((tr.status === 'OPEN' || tr.status === 'PENDING') && (tr.pending_action === 'CLOSE' || tr.pending_action === 'CANCEL')) {
        if (cmd && cmd.status === 'FAILED' && (cmd.action === 'CLOSE' || cmd.action === 'CANCEL')) {
          failedCmdCount++;
        }
        if (!lastError && tr.last_error) {
          lastError = String(tr.last_error);
        }
        continue;
      }
      if ((tr.status === 'OPEN' || tr.status === 'PENDING') && !tr.execution_verified) {
        if (cmd && cmd.status === 'FAILED' && cmd.action === 'OPEN') {
          failedCmdCount++;
        } else {
          queuedCount++;
        }
      }
      if (!lastError && tr.last_error) {
        lastError = String(tr.last_error);
      }
    }

    for (const cmd of sCmds) {
      if (cmd.status === 'FAILED' && cmd.action === 'OPEN' && latestCmdByTrade.size === 0) {
        failedCmdCount++;
      }
    }

    const totalTargets = sTrades.length;
    const failedCount = Math.max(rejectedTrades.length, failedCmdCount);
    const masterTrade = sTrades.find((t) => Number(t.account_id) === Number(s.master_account_id));
    const masterStatus =
      s.status === 'PENDING_VALIDATION'
        ? 'PENDING_VALIDATION'
        : masterTrade
          ? masterTrade.status === 'REJECTED'
            ? 'REJECTED'
            : (masterTrade.pending_action === 'CLOSE' || masterTrade.pending_action === 'CANCEL') &&
                (masterTrade.status === 'OPEN' || masterTrade.status === 'PENDING')
              ? 'CLOSING'
              : !masterTrade.execution_verified && (masterTrade.status === 'OPEN' || masterTrade.status === 'PENDING')
                ? 'QUEUED'
                : String(masterTrade.status)
          : 'NONE';

    let executionState: SignalExecutionSummary['execution_state'] = 'CONFIRMED_OPEN';
    if (s.status === 'PENDING_VALIDATION') {
      executionState = 'PENDING_VALIDATION';
    } else if (s.status === 'CLOSED') {
      executionState = 'CLOSED';
    } else if (s.status === 'CANCELLED') {
      executionState = 'CANCELLED';
    } else if (totalTargets > 0 && failedCount >= totalTargets) {
      executionState = 'FAILED';
    } else if (closingCount > 0 && failedCount === 0) {
      executionState = 'CLOSING';
    } else if (verifiedCount > 0 && (failedCount > 0 || queuedCount > 0)) {
      executionState = 'PARTIAL_EXECUTED';
    } else if (verifiedCount === 0 && queuedCount > 0) {
      executionState = 'QUEUED';
    } else if (failedCount > 0) {
      executionState = 'PARTIAL_EXECUTED';
    } else if (pendingCount > 0 && openCount === 0) {
      executionState = 'CONFIRMED_PENDING';
    } else {
      executionState = 'CONFIRMED_OPEN';
    }

    const execution_summary: SignalExecutionSummary = {
      execution_state: executionState,
      master_status: masterStatus,
      total_targets: totalTargets,
      executed_count: verifiedCount,
      open_count: openCount,
      pending_count: pendingCount,
      queued_count: queuedCount,
      closing_count: closingCount,
      failed_count: failedCount,
      closed_count: closedCount,
      last_error: lastError,
    };

    return {
      ...s,
      tp_targets: parseTpTargetsJson(s.tp_targets_json, [s.tp1, s.tp2, s.tp3]),
      target_account_ids: JSON.parse(String(s.target_account_ids || '[]')),
      execution_summary,
    };
  });

  const rawTrades = db
    .prepare(
      `SELECT t.*, a.label as account_label, a.login as account_login, a.role as account_role
       FROM trade_executions t
       JOIN mt5_accounts a ON a.id = t.account_id
       WHERE a.owner_user_id = ?
       ORDER BY CASE WHEN t.status IN ('OPEN', 'PENDING') THEN 0 ELSE 1 END, t.id DESC
       LIMIT 250`
    )
    .all(ownerUserId) as Record<string, unknown>[];
  const trades = rawTrades.map((t) => ({
    ...t,
    tp_targets: parseTpTargetsJson(t.tp_targets_json, [t.tp1, t.tp2, t.tp3]),
    pending_action: t.pending_action ? String(t.pending_action) : '',
    execution_verified: Boolean(t.execution_verified),
    last_error: t.last_error ? String(t.last_error) : '',
    peak_price: t.peak_price !== null && t.peak_price !== undefined ? Number(t.peak_price) : null,
    peak_profit_pips: Number(t.peak_profit_pips ?? 0),
    be_applied: Boolean(t.be_applied),
    trailing_active: Boolean(t.trailing_active),
  }));

  const errors = db
    .prepare(
      `SELECT e.*, a.label as account_label, a.login as account_login
       FROM terminal_errors e
       LEFT JOIN mt5_accounts a ON a.id = e.account_id
       WHERE COALESCE(e.owner_user_id, a.owner_user_id) = ?
       ORDER BY e.resolved ASC, e.id DESC
       LIMIT 100`
    )
    .all(ownerUserId) as Record<string, unknown>[];

  const logs = db
    .prepare(
      `SELECT l.*, a.label as account_label, a.login as account_login
       FROM execution_logs l
       LEFT JOIN mt5_accounts a ON a.id = l.account_id
       WHERE COALESCE(l.owner_user_id, a.owner_user_id) = ?
       ORDER BY l.id DESC
       LIMIT 200`
    )
    .all(ownerUserId) as Record<string, unknown>[];

  const equitySnapshots = db
    .prepare('SELECT * FROM equity_snapshots WHERE owner_user_id = ? ORDER BY id ASC LIMIT 120')
    .all(ownerUserId);

  const scopedDiagnostics = bridgeDiagnostics
    .filter((d) => d.owner_user_id === ownerUserId)
    .slice(0, 50);

  const subscription =
    role === 'master_trader' ? syncAndGetUserSubscription(ownerUserId) : null;
  const usage = getUserAccountUsage(ownerUserId);

  const telegramSettings = getTelegramSettings(ownerUserId);
  const channelStatsMap = getTelegramChannelStatsMap(ownerUserId);
  const telegramChannels = (
    db
      .prepare('SELECT * FROM telegram_channels WHERE owner_user_id = ? ORDER BY id DESC')
      .all(ownerUserId) as Record<string, unknown>[]
  ).map((ch) => serializeTelegramChannel(ch, channelStatsMap));
  const telegramMessages = (
    db
      .prepare('SELECT * FROM telegram_messages WHERE owner_user_id = ? ORDER BY id DESC LIMIT 120')
      .all(ownerUserId) as Record<string, unknown>[]
  ).map(serializeTelegramMessage);
  const telegramFormats = (
    db
      .prepare(
        `SELECT f.*, COALESCE(NULLIF(f.created_by_name, ''), u.name, 'Trader Maître') as creator_name
         FROM telegram_signal_formats f
         LEFT JOIN users u ON u.id = f.owner_user_id
         ORDER BY f.use_count DESC, f.id DESC
         LIMIT 200`
      )
      .all() as Record<string, unknown>[]
  ).map(serializeTelegramFormat);
  const telegramVisualExamples = listVisualExamplesForOwner(ownerUserId);

  return {
    accounts,
    signals,
    trades,
    errors,
    logs,
    equitySnapshots,
    marketPrices: getEffectiveMarketPrices(ownerUserId),
    bridgeDiagnostics: scopedDiagnostics,
    telegramSettings,
    telegramChannels,
    telegramMessages,
    telegramFormats,
    telegramVisualExamples,
    globalProtection: getGlobalProtectionWithLiveStatus(ownerUserId),
    subscription,
    usage,
  };
}

function broadcastMarketTicks(targetOwnerId?: number) {
  if (authedSockets.size === 0) return;
  for (const [ws, wsUser] of authedSockets.entries()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (targetOwnerId !== undefined && wsUser.id !== targetOwnerId) continue;
    if (wsUser.role === 'master_trader') {
      const sub = syncAndGetUserSubscription(wsUser.id);
      if (!isSubscriptionCurrentlyActive(sub)) continue;
    }
    ws.send(
      JSON.stringify({
        type: 'market:ticks',
        marketPrices: getEffectiveMarketPrices(wsUser.id),
        timestamp: new Date().toISOString(),
      })
    );
  }
}

function broadcastSnapshot(ownerUserId?: number | null) {
  if (authedSockets.size === 0) return;
  for (const [ws, wsUser] of authedSockets.entries()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (ownerUserId !== undefined && ownerUserId !== null && wsUser.id !== ownerUserId) continue;

    if (wsUser.role === 'master_trader') {
      const sub = syncAndGetUserSubscription(wsUser.id);
      if (!isSubscriptionCurrentlyActive(sub)) {
        ws.send(JSON.stringify({ type: 'subscription:locked', subscription: sub }));
        ws.close();
        authedSockets.delete(ws);
        continue;
      }
    }

    const payload = JSON.stringify({
      type: 'state:sync',
      payload: getFullStateSnapshot(wsUser.id, wsUser.role),
      timestamp: new Date().toISOString(),
    });
    ws.send(payload);
  }
}

interface AuthedRequest extends Request {
  user?: SafeUser;
}

const SESSION_COOKIE_NAME = 'am_session';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function isSecureCookieRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (req.secure || xfProto.includes('https')) {
    return true;
  }
  const appUrl = String(process.env.APP_URL || '').trim().toLowerCase();
  if (appUrl.startsWith('https://')) {
    try {
      const appHost = new URL(appUrl).host;
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (reqHost && appHost && reqHost === appHost) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const secure = isSecureCookieRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_TTL_SEC}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const secure = isSecureCookieRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function extractAuthFromRequest(req: Request): { token: string | undefined; viaCookie: boolean } {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const t = header.slice(7).trim();
    if (t) return { token: t, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: undefined, viaCookie: false };
}

function getUserFromToken(token: string | undefined): SafeUser | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.active = 1
       LIMIT 1`
    )
    .get(tokenHash) as DbUser | undefined;
  return row ? serializeUser(row) : null;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const { token, viaCookie } = extractAuthFromRequest(req);
  if (viaCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
    const xrw = req.header('X-Requested-With');
    if (xrw !== 'AccountManager') {
      res.status(403).json({ error: 'Requête mutante refusée (en-tête CSRF manquant).' });
      return;
    }
    const originHeader = req.headers.origin;
    if (originHeader && !isOriginAllowedForCors(originHeader, req)) {
      res.status(403).json({ error: 'Origine de requête non autorisée.' });
      return;
    }
  }

  const user = getUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  req.user = user;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Permissions insuffisantes pour cette action.' });
      return;
    }
    next();
  };
}

function requireActiveSubscription(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  if (req.user.role === 'super_admin') {
    next();
    return;
  }
  if (req.user.role === 'master_trader') {
    const sub = syncAndGetUserSubscription(req.user.id);
    if (!isSubscriptionCurrentlyActive(sub)) {
      res.status(403).json({
        error: 'Abonnement inactif, expiré ou en attente de validation par le Super Admin.',
        code: 'SUBSCRIPTION_REQUIRED',
        subscription: sub,
      });
      return;
    }
    next();
    return;
  }
  // Legacy non-SaaS roles (operator/viewer) only access if explicitly active, blocked from cross-tenant data
  res.status(403).json({ error: 'Accès réservé aux abonnés Trader Maître ou au Super Admin.' });
}

interface BridgeRequest extends Request {
  bridgeAccount?: Record<string, unknown>;
}

function isAccountOwnerSubscriptionActive(ownerUserId: number | null): { ok: boolean; reason?: string } {
  if (!ownerUserId) return { ok: false, reason: 'Compte MT5 sans propriétaire associé' };
  const owner = db
    .prepare('SELECT id, role, active FROM users WHERE id = ? LIMIT 1')
    .get(ownerUserId) as { id: number; role: UserRole; active: number } | undefined;
  if (!owner || !owner.active) {
    return { ok: false, reason: 'Compte utilisateur propriétaire suspendu ou supprimé' };
  }
  if (owner.role === 'super_admin') {
    return { ok: true };
  }
  if (owner.role === 'master_trader') {
    const sub = syncAndGetUserSubscription(owner.id);
    if (!isSubscriptionCurrentlyActive(sub)) {
      return { ok: false, reason: 'Abonnement Trader Maître non validé, suspendu ou expiré' };
    }
    return { ok: true };
  }
  return { ok: false, reason: 'Rôle propriétaire non autorisé' };
}

function resolveBridgeValidityConfig(params: {
  mode?: unknown;
  days?: unknown;
  expiresAt?: unknown;
  fallbackMode?: string;
  fallbackDays?: number | null;
  fallbackExpiresAt?: string | null;
}): {
  mode: BridgeTokenValidityMode;
  days: number | null;
  expiresAt: string | null;
  error?: string;
} {
  const rawMode =
    params.mode !== undefined ? String(params.mode) : String(params.fallbackMode || 'unlimited');
  const mode: BridgeTokenValidityMode =
    rawMode === 'days' || rawMode === 'date' ? rawMode : 'unlimited';

  if (mode === 'unlimited') {
    return { mode: 'unlimited', days: null, expiresAt: null };
  }

  if (mode === 'days') {
    const rawDays =
      params.days !== undefined && params.days !== null && params.days !== ''
        ? Number(params.days)
        : Number(params.fallbackDays || 30);
    if (!Number.isFinite(rawDays) || rawDays < 1 || rawDays > 3650) {
      return {
        mode: 'days',
        days: 30,
        expiresAt: null,
        error: 'La durée de validité du jeton doit être comprise entre 1 et 3650 jours.',
      };
    }
    const cleanDays = Math.round(rawDays);
    return {
      mode: 'days',
      days: cleanDays,
      expiresAt: formatSqlUtc(new Date(Date.now() + cleanDays * 86_400_000)),
    };
  }

  const rawDate =
    params.expiresAt !== undefined && params.expiresAt !== null && String(params.expiresAt).trim() !== ''
      ? String(params.expiresAt).trim()
      : params.fallbackExpiresAt || '';
  if (!rawDate) {
    return {
      mode: 'date',
      days: null,
      expiresAt: null,
      error: 'Veuillez choisir une date d’expiration précise pour le jeton Bridge.',
    };
  }
  const parsedMs = rawDate.includes('T')
    ? Date.parse(rawDate.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(rawDate) ? rawDate : rawDate)
    : parseSqlUtcMs(rawDate);
  if (!Number.isFinite(parsedMs) || Number.isNaN(parsedMs)) {
    return {
      mode: 'date',
      days: null,
      expiresAt: null,
      error: 'Format de date d’expiration invalide.',
    };
  }
  return {
    mode: 'date',
    days: null,
    expiresAt: formatSqlUtc(new Date(parsedMs)),
  };
}

function isBridgeTokenExpired(acc: Record<string, unknown>): boolean {
  if (String(acc.bridge_token_validity_mode || 'unlimited') === 'unlimited') return false;
  if (!acc.bridge_token_expires_at) return false;
  const expMs = parseSqlUtcMs(String(acc.bridge_token_expires_at));
  return expMs > 0 && expMs <= Date.now();
}

function handleExpiredBridgeToken(acc: Record<string, unknown>, routePath: string) {
  const accountId = Number(acc.id);
  const ownerId = acc.owner_user_id !== null && acc.owner_user_id !== undefined ? Number(acc.owner_user_id) : null;
  recordBridgeDiagnostic({
    owner_user_id: ownerId,
    method: 'POST',
    path: routePath,
    status: 403,
    accountLabel: String(acc.label),
    login: String(acc.login),
    tokenPrefix: String(acc.bridge_token_prefix),
    detail: `Jeton Bridge expiré depuis le ${String(acc.bridge_token_expires_at)} — prolongez ou régénérez le jeton`,
  });
  const createdErr = addTerminalError({
    ownerUserId: ownerId,
    accountId,
    code: 'BRIDGE_TOKEN_EXPIRED',
    severity: 'critical',
    message: `Le jeton Bridge EA de « ${String(acc.label)} » (${String(acc.login)}) a expiré. Prolongez sa validité ou régénérez un jeton dans Comptes MT5.`,
  });
  if (createdErr && ownerId) {
    addLog({
      ownerUserId: ownerId,
      level: 'ERROR',
      category: 'BRIDGE',
      accountId,
      actor: 'Sécurité Bridge',
      message: `Accès EA bloqué : jeton Bridge expiré sur ${String(acc.label)} (${String(acc.login)})`,
    });
    broadcastSnapshot(ownerId);
  }
}

function requireBridgeAuth(req: BridgeRequest, res: Response, next: NextFunction) {
  const token = req.header('X-Bridge-Token')?.trim();
  const routePath = req.originalUrl.split('?')[0];
  // Never emit a fake 401 SERVER_EMPTY_AFTER_RESTART while Supabase hydration is still in flight
  if (!isBridgeStorageReady()) {
    res.setHeader('Retry-After', '3');
    res.status(503).json({
      error: 'Serveur en cours de synchronisation Supabase. Reprise automatique dans quelques secondes.',
      code: 'SERVER_HYDRATING',
      retryable: true,
    });
    return;
  }
  if (!token) {
    recordBridgeDiagnostic({
      owner_user_id: null,
      method: req.method,
      path: routePath,
      status: 401,
      accountLabel: null,
      login: req.body?.login ? String(req.body.login) : null,
      tokenPrefix: null,
      detail: 'En-tête X-Bridge-Token manquant',
    });
    res.status(401).json({ error: 'Jeton Bridge X-Bridge-Token manquant.' });
    return;
  }
  const tokenHash = hashBridgeToken(token);
  const acc = db
    .prepare('SELECT * FROM mt5_accounts WHERE bridge_token_hash = ? LIMIT 1')
    .get(tokenHash) as Record<string, unknown> | undefined;
  if (!acc) {
    const looksMasked =
      token.length < 16 || /[•?\s]/.test(token) || /collez\s+le\s+jeton/i.test(token);
    const totalAccounts = (
      db.prepare('SELECT COUNT(*) as c FROM mt5_accounts').get() as { c: number }
    ).c;
    const supa = getSupabaseSyncStatus();
    const detailMsg = looksMasked
      ? 'Jeton Bridge masqué/incomplet — vérifiez InpBridgeToken ou téléchargez l’EA v4.33'
      : totalAccounts === 0
        ? supa.configured
          ? 'Aucun compte MT5 trouvé dans Supabase PostgreSQL. Vérifiez DATABASE_URL/DIRECT_URL ou synchronisez le compte.'
          : 'Base réinitialisée après redémarrage : aucun compte MT5 enregistré. Configurez Supabase PostgreSQL ou restaurez la sauvegarde.'
        : 'Jeton Bridge invalide — régénérez ou vérifiez InpBridgeToken';
    const userErrorMsg = looksMasked
      ? 'Jeton Bridge MT5 masqué ou incomplet. Vérifiez InpBridgeToken ou téléchargez l’EA v4.33.'
      : totalAccounts === 0
        ? 'Aucun compte MT5 actif sur le serveur. Vérifiez la connexion Supabase ou re-synchronisez le compte.'
        : 'Jeton Bridge MT5 invalide.';
    const maskedPrefix = looksMasked
      ? 'masqué/incomplet'
      : token.length <= 10
        ? `<court len=${token.length}>`
        : `${token.slice(0, 8)}••••`;
    recordBridgeDiagnostic({
      owner_user_id: null,
      method: req.method,
      path: routePath,
      status: 401,
      accountLabel: null,
      login: req.body?.login ? String(req.body.login) : null,
      tokenPrefix: maskedPrefix,
      detail: detailMsg,
    });
    res.status(401).json({
      error: userErrorMsg,
      token_prefix: maskedPrefix,
      token_len: token.length,
      hint: 'Vérifiez que ce jeton a été généré sur cette même URL serveur et que l’EA v4.33 est à jour.',
      ...(totalAccounts === 0 && !looksMasked ? { code: 'SERVER_EMPTY_AFTER_RESTART' } : {}),
    });
    return;
  }

  // Bridge token validity is anchored to each owner's active subscription first
  const ownerId = acc.owner_user_id !== null && acc.owner_user_id !== undefined ? Number(acc.owner_user_id) : null;
  const subCheck = isAccountOwnerSubscriptionActive(ownerId);
  if (!subCheck.ok) {
    recordBridgeDiagnostic({
      owner_user_id: ownerId,
      method: req.method,
      path: routePath,
      status: 403,
      accountLabel: String(acc.label),
      login: String(acc.login),
      tokenPrefix: String(acc.bridge_token_prefix),
      detail: subCheck.reason || 'Abonnement inactif',
    });
    res.status(403).json({
      error: subCheck.reason || 'Abonnement inactif.',
      code: 'SUBSCRIPTION_INACTIVE',
    });
    return;
  }

  // Only enforce manual token date/days expiration if explicitly configured (unlimited = linked to subscription)
  if (isBridgeTokenExpired(acc)) {
    handleExpiredBridgeToken(acc, routePath);
    res.status(403).json({
      error: 'Jeton Bridge EA expiré. Passez en mode lié à l’abonnement ou prolongez sa validité dans Comptes MT5.',
      code: 'BRIDGE_TOKEN_EXPIRED',
    });
    return;
  }

  req.bridgeAccount = acc;
  next();
}

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const cookies = parseCookies(request.headers.cookie);
  const token = url.searchParams.get('token') || cookies[SESSION_COOKIE_NAME] || undefined;
  const user = getUserFromToken(token);
  if (!user) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  if (user.role === 'master_trader') {
    const sub = syncAndGetUserSubscription(user.id);
    if (!isSubscriptionCurrentlyActive(sub)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    authedSockets.set(ws, user);
    ws.send(
      JSON.stringify({
        type: 'state:sync',
        payload: getFullStateSnapshot(user.id, user.role),
      })
    );
    ws.on('close', () => {
      authedSockets.delete(ws);
    });
  });
});

// ================= NETWORK LAN DISCOVERY =================
app.get('/api/network/lan-info', requireAuth, (_req, res) => {
  res.json(getLocalLanInfo(PORT));
});

// ================= LOCAL CONFIG STORAGE, EXPORT & IMPORT =================
function parseModulesSelection(raw: unknown, isSuperAdmin: boolean) {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    telegram: obj.telegram === undefined ? true : Boolean(obj.telegram),
    ai_agent: obj.ai_agent === undefined ? true : Boolean(obj.ai_agent),
    mt5_accounts: obj.mt5_accounts === undefined ? true : Boolean(obj.mt5_accounts),
    platform_saas: isSuperAdmin && Boolean(obj.platform_saas),
  };
}

app.get(
  '/api/local-config/status',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const status = getLocalConfigStatus(req.user!.id, req.user!.role === 'super_admin');
    res.json({ status });
  }
);

// ================= MYSQL EXTERNE & SYNC BIDIRECTIONNELLE (SUPER ADMIN) =================
app.get(
  '/api/database/mysql/status',
  requireAuth,
  requireRoles('super_admin'),
  (_req: AuthedRequest, res) => {
    res.json({ status: getMysqlSyncStatus() });
  }
);

app.post(
  '/api/database/mysql/test',
  requireAuth,
  requireRoles('super_admin'),
  async (_req: AuthedRequest, res) => {
    const result = await testMysqlConnection();
    res.status(result.ok ? 200 : 503).json({ ...result, status: getMysqlSyncStatus() });
  }
);

app.post(
  '/api/database/mysql/sync',
  requireAuth,
  requireRoles('super_admin'),
  async (_req: AuthedRequest, res) => {
    const status = await runMysqlBidirectionalSync('manual');
    res.status(status.lastError ? 503 : 200).json({ ok: !status.lastError, status });
  }
);

app.put(
  '/api/database/mysql/config',
  requireAuth,
  requireRoles('super_admin'),
  (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { autoSyncEnabled?: boolean; intervalSec?: number };
    const status = configureMysqlAutoSync({
      enabled: typeof body.autoSyncEnabled === 'boolean' ? body.autoSyncEnabled : undefined,
      intervalSec:
        typeof body.intervalSec === 'number' && Number.isFinite(body.intervalSec)
          ? body.intervalSec
          : undefined,
    });
    res.json({ ok: true, status });
  }
);

app.get(
  '/api/database/mysql/export-sql',
  requireAuth,
  requireRoles('super_admin'),
  (req: AuthedRequest, res) => {
    try {
      const includeData = String(req.query.includeData || 'false').toLowerCase() === 'true';
      const sql = generateMysqlDumpSql({ includeData });
      const dateStamp = new Date().toISOString().slice(0, 10);
      const fileName = includeData
        ? `account_manager_mysql_full_${dateStamp}.sql`
        : `account_manager_mysql_schema_${dateStamp}.sql`;
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(sql);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erreur lors de la génération de l’export SQL.',
      });
    }
  }
);

app.post(
  '/api/local-config/sync',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    try {
      const status = syncLocalConfigSnapshot(req.user!.id, {
        includePlatform: req.user!.role === 'super_admin',
        checkpointWal: true,
        actorName: req.user!.name,
      });
      res.json({ ok: true, status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde locale.',
      });
    }
  }
);

app.post(
  '/api/local-config/restore-local',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const isSuperAdmin = req.user!.role === 'super_admin';
    const modules = parseModulesSelection(req.body?.modules, isSuperAdmin);
    const mergeMode = req.body?.merge_mode === 'replace' ? 'replace' : 'merge';

    try {
      const result = restoreFromLocalDiskSnapshot({
        ownerUserId: ownerId,
        userName: req.user!.name,
        userRole: req.user!.role,
        modules,
        mergeMode,
      });

      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'SYSTEM',
        actor: req.user!.name,
        message: `Configuration restaurée depuis le disque local (${result.restored.telegram_channels} canaux, ${result.restored.ai_formats} formats IA, ${result.restored.mt5_accounts} comptes MT5)`,
      });

      if (result.restored.platform_saas) {
        broadcastSnapshot();
      } else {
        broadcastSnapshot(ownerId);
      }

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible de restaurer la configuration depuis le disque local.',
      });
    }
  }
);

app.post(
  '/api/local-config/export',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const isSuperAdmin = req.user!.role === 'super_admin';
    const modules = parseModulesSelection(req.body?.modules, isSuperAdmin);
    const mode = req.body?.mode === 'none' ? 'none' : 'passphrase';
    const passphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : '';

    if (!modules.telegram && !modules.ai_agent && !modules.mt5_accounts && !modules.platform_saas) {
      res.status(400).json({ error: 'Sélectionnez au moins un module à exporter.' });
      return;
    }

    try {
      const bundle = exportPortableConfigBundle({
        ownerUserId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
        modules,
        mode,
        passphrase,
      });
      res.json({ ok: true, bundle });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur lors de la génération de l’export.',
      });
    }
  }
);

app.post(
  '/api/local-config/inspect',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    try {
      const summary = inspectPortableConfigBundle(req.body?.bundle);
      res.json({ ok: true, inspect: summary });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Fichier de sauvegarde invalide.',
      });
    }
  }
);

app.post(
  '/api/local-config/import',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const isSuperAdmin = req.user!.role === 'super_admin';
    const modules = parseModulesSelection(req.body?.modules, isSuperAdmin);
    const mergeMode = req.body?.merge_mode === 'replace' ? 'replace' : 'merge';
    const passphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : '';
    const allowSkipSecrets = Boolean(req.body?.allow_skip_secrets);

    if (!modules.telegram && !modules.ai_agent && !modules.mt5_accounts && !modules.platform_saas) {
      res.status(400).json({ error: 'Sélectionnez au moins un module à importer.' });
      return;
    }

    try {
      const result = importConfigBundle({
        ownerUserId: ownerId,
        userName: req.user!.name,
        userRole: req.user!.role,
        bundle: req.body?.bundle,
        modules,
        mergeMode,
        passphrase,
        allowSkipSecrets,
      });

      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'SYSTEM',
        actor: req.user!.name,
        message: `Configuration importée (${mergeMode === 'replace' ? 'remplacement' : 'fusion'}) : ${result.restored.telegram_channels} canaux, ${result.restored.ai_formats} formats IA, ${result.restored.mt5_accounts} comptes MT5`,
      });

      if (result.restored.platform_saas) {
        broadcastSnapshot();
      } else {
        broadcastSnapshot(ownerId);
      }

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Échec de l’importation de la configuration.',
      });
    }
  }
);

// ================= PUBLIC SAAS VITRINE DATA =================
app.get('/api/public/site-data', (_req, res) => {
  const profiles = (
    db
      .prepare('SELECT * FROM subscription_profiles WHERE active = 1 ORDER BY sort_order ASC, id ASC')
      .all() as Record<string, unknown>[]
  ).map(serializeProfile);

  const paymentMethods = listPaymentMethods(true);
  const paymentSettings = getPlatformSettings();
  res.json({ profiles, paymentMethods, paymentSettings });
});

// ================= AUTH & PUBLIC SUBSCRIBER REGISTRATION =================
app.get('/api/auth/status', (_req, res) => {
  const count = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  res.json({
    needsBootstrap: count === 0,
    userCount: count,
    requiresPasscode: Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim()),
  });
});

app.post('/api/auth/bootstrap', (req, res) => {
  const { name, email, phone = '', password, passcode, seedDemo } = req.body ?? {};
  const count = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (count > 0) {
    res.status(409).json({ error: 'Un administrateur est déjà configuré. Veuillez vous connecter.' });
    return;
  }

  const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
  if (envPasscode && passcode !== envPasscode) {
    res.status(403).json({ error: 'Code de bootstrap administrateur invalide.' });
    return;
  }

  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Nom complet requis (min. 2 caractères).' });
    return;
  }
  if (typeof email !== 'string' || !email.includes('@')) {
    res.status(400).json({ error: 'Adresse e-mail valide requise.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Mot de passe requis (min. 8 caractères).' });
    return;
  }

  try {
    const cleanEmail = email.trim().toLowerCase();
    const matricule = generateUniqueMatricule('AM-SA');
    const pwHash = hashPassword(password);

    const { userId, token } = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO users (matricule, name, email, phone, password_hash, role, active)
           VALUES (?, ?, ?, ?, ?, 'super_admin', 1)`
        )
        .run(matricule, name.trim(), cleanEmail, String(phone || '').trim(), pwHash);

      const createdUserId = Number(info.lastInsertRowid);
      getOrCreateTelegramSettingsRow(createdUserId);
      const { token: sessToken, tokenHash } = generateOpaqueToken('sess');
      db.prepare(
        `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+7 days'))`
      ).run(tokenHash, createdUserId);

      if (seedDemo !== false) {
        seedDemoEnvironment(name.trim(), createdUserId);
      }

      addLog({
        ownerUserId: createdUserId,
        level: 'SUCCESS',
        category: 'AUTH',
        actor: name.trim(),
        message: `Initialisation Super Admin effectuée pour ${cleanEmail}`,
        details: seedDemo !== false ? 'Environnement MAM de démonstration initialisé' : 'Base vierge initialisée',
      });

      return { userId: createdUserId, token: sessToken };
    })();

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: serializeUser(user),
      subscription: null,
      usage: getUserAccountUsage(userId),
    });
  } catch (err) {
    console.error('[BOOTSTRAP] Erreur initialisation Super Admin:', err);
    const msg =
      err instanceof Error && err.message.includes('UNIQUE')
        ? 'Un compte ou matricule identique existe déjà.'
        : 'Impossible d’initialiser la plateforme SaaS côté serveur.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/auth/register', (req, res) => {
  const {
    name,
    email,
    phone,
    password,
    profile_id,
    payment_method_id,
    payment_phone,
    payment_reference,
    payment_proof_image,
  } = req.body ?? {};

  const adminCount = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'super_admin'").get() as { c: number }
  ).c;
  if (adminCount === 0) {
    res.status(400).json({ error: 'La plateforme doit d’abord être initialisée par le Super Admin.' });
    return;
  }

  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Nom complet requis (min. 2 caractères).' });
    return;
  }
  if (typeof email !== 'string' || !email.includes('@') || email.trim().length < 5) {
    res.status(400).json({ error: 'Adresse e-mail valide requise.' });
    return;
  }
  const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
  if (cleanPhone.replace(/[^0-9]/g, '').length < 6) {
    res.status(400).json({ error: 'Numéro de téléphone personnel valide requis.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Mot de passe requis (min. 8 caractères).' });
    return;
  }

  // Resolve active payment method (or fallback to first active method if omitted)
  let resolvedMethod: PaymentMethod | null = null;
  if (payment_method_id !== undefined && payment_method_id !== null && Number(payment_method_id) > 0) {
    const pmRow = db
      .prepare('SELECT * FROM payment_methods WHERE id = ? AND active = 1 LIMIT 1')
      .get(Number(payment_method_id)) as Record<string, unknown> | undefined;
    if (!pmRow) {
      res.status(400).json({ error: 'Méthode de paiement sélectionnée invalide ou désactivée.' });
      return;
    }
    resolvedMethod = serializePaymentMethod(pmRow);
  } else {
    const activeMethods = listPaymentMethods(true);
    if (activeMethods.length > 0) {
      resolvedMethod = activeMethods[0];
    }
  }

  const methodType: PaymentMethodType = resolvedMethod?.type || 'mobile_money';
  const methodLabel = resolvedMethod
    ? `${resolvedMethod.provider_name}${resolvedMethod.network_or_chain ? ` (${resolvedMethod.network_or_chain})` : ''}`
    : 'Mobile Money';

  const cleanPaymentPhone = typeof payment_phone === 'string' ? payment_phone.trim() : '';
  const cleanPaymentRef = typeof payment_reference === 'string' ? payment_reference.trim() : '';
  const hasImagePayload = typeof payment_proof_image === 'string' && payment_proof_image.trim().length > 0;

  if (cleanPaymentRef.length < 3 && !hasImagePayload) {
    res.status(400).json({
      error: 'Veuillez saisir une référence de paiement (min. 3 car.) ou importer une capture d’écran de la transaction.',
    });
    return;
  }

  if (methodType === 'mobile_money') {
    if (cleanPaymentPhone.length > 0 && cleanPaymentPhone.replace(/[^0-9]/g, '').length < 6) {
      res.status(400).json({ error: 'Numéro expéditeur Mobile Money invalide (min. 6 chiffres).' });
      return;
    }
    if (!hasImagePayload && cleanPaymentPhone.replace(/[^0-9]/g, '').length < 6) {
      res.status(400).json({
        error: 'Le numéro de téléphone expéditeur Mobile Money est requis avec la référence (ou importez une capture).',
      });
      return;
    }
  }

  const profileIdNum = Number(profile_id);
  const profileRow = db
    .prepare('SELECT * FROM subscription_profiles WHERE id = ? AND active = 1 LIMIT 1')
    .get(profileIdNum) as Record<string, unknown> | undefined;
  if (!profileRow) {
    res.status(400).json({ error: 'Veuillez sélectionner un profil d’abonnement valide.' });
    return;
  }

  const cleanEmail = email.trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(cleanEmail);
  if (exists) {
    res.status(409).json({ error: 'Un compte utilisateur existe déjà avec cette adresse e-mail.' });
    return;
  }

  let savedProofFilename = '';
  if (hasImagePayload) {
    try {
      savedProofFilename = savePaymentProofBase64(payment_proof_image).filename;
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Capture de paiement invalide.',
      });
      return;
    }
  }

  const profile = serializeProfile(profileRow);
  const matricule = generateUniqueMatricule('AM-26');
  const pwHash = hashPassword(password);

  try {
    const createSubscriberTx = db.transaction(() => {
      const userInfo = db
        .prepare(
          `INSERT INTO users (matricule, name, email, phone, password_hash, role, active)
           VALUES (?, ?, ?, ?, ?, 'master_trader', 1)`
        )
        .run(matricule, name.trim(), cleanEmail, cleanPhone, pwHash);

      const userId = Number(userInfo.lastInsertRowid);

      db.prepare(
        `INSERT INTO subscriptions (
          user_id, profile_id, profile_name, matricule,
          max_master_accounts, max_client_accounts, duration_days, amount, currency,
          payment_method_id, payment_method_type, payment_method, payment_phone, payment_reference,
          payment_proof_path, payment_status, subscription_status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending_payment', '')`
      ).run(
        userId,
        profile.id,
        profile.name,
        matricule,
        profile.max_master_accounts,
        profile.max_client_accounts,
        profile.duration_days,
        profile.price,
        profile.currency,
        resolvedMethod?.id ?? null,
        methodType,
        methodLabel,
        cleanPaymentPhone,
        cleanPaymentRef,
        savedProofFilename
      );

      const { token, tokenHash } = generateOpaqueToken('sess');
      db.prepare(
        `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+7 days'))`
      ).run(tokenHash, userId);

      return { userId, token };
    });

    const { userId, token } = createSubscriberTx();
    getOrCreateTelegramSettingsRow(userId);

    addLog({
      ownerUserId: userId,
      level: 'INFO',
      category: 'AUTH',
      actor: name.trim(),
      message: `Inscription Trader Maître (${matricule}) — Profil « ${profile.name} », en attente de validation (${methodLabel})`,
      details: `Réf: ${cleanPaymentRef || 'Capture jointe'} · Expéditeur: ${cleanPaymentPhone || 'N/A'}${savedProofFilename ? ' · Capture reçue' : ''}`,
    });

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
    const subscription = syncAndGetUserSubscription(userId);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: serializeUser(user),
      subscription,
      usage: getUserAccountUsage(userId),
    });
  } catch (err) {
    deletePaymentProofFile(savedProofFilename);
    throw err;
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'E-mail et mot de passe requis.' });
    return;
  }
  const cleanEmail = email.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ? LIMIT 1').get(cleanEmail) as DbUser | undefined;
  if (!user || !user.active || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Identifiants invalides ou compte désactivé.' });
    return;
  }

  const { token, tokenHash } = generateOpaqueToken('sess');
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+7 days'))`
  ).run(tokenHash, user.id);

  const safeUser = serializeUser(user);
  if (safeUser.role === 'super_admin' || safeUser.role === 'master_trader') {
    getOrCreateTelegramSettingsRow(safeUser.id);
  }
  const subscription =
    safeUser.role === 'master_trader' ? syncAndGetUserSubscription(safeUser.id) : null;

  addLog({
    ownerUserId: safeUser.id,
    level: 'INFO',
    category: 'AUTH',
    actor: safeUser.name,
    message: `Connexion utilisateur (${safeUser.role})`,
  });

  setSessionCookie(req, res, token);
  res.json({
    token,
    user: safeUser,
    subscription,
    usage: getUserAccountUsage(safeUser.id),
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  const { token } = extractAuthFromRequest(req);
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const u = req.user!;
  const subscription = u.role === 'master_trader' ? syncAndGetUserSubscription(u.id) : null;
  res.json({
    user: u,
    subscription,
    usage: getUserAccountUsage(u.id),
  });
});

// ================= SUBSCRIBER SUBSCRIPTION & PAYMENT SELF-SERVICE =================
app.get('/api/subscription/me', requireAuth, (req: AuthedRequest, res) => {
  const u = req.user!;
  const subscription = u.role === 'master_trader' ? syncAndGetUserSubscription(u.id) : null;
  const profiles = (
    db
      .prepare('SELECT * FROM subscription_profiles WHERE active = 1 ORDER BY sort_order ASC, id ASC')
      .all() as Record<string, unknown>[]
  ).map(serializeProfile);

  res.json({
    user: u,
    subscription,
    usage: getUserAccountUsage(u.id),
    profiles,
    paymentMethods: listPaymentMethods(true),
    paymentSettings: getPlatformSettings(),
  });
});

app.post(
  '/api/subscription/submit-payment',
  requireAuth,
  requireRoles('master_trader'),
  (req: AuthedRequest, res) => {
    const u = req.user!;
    const subRow = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? LIMIT 1').get(u.id) as
      | Record<string, unknown>
      | undefined;
    const sub = syncAndGetUserSubscription(u.id);
    if (!sub || !subRow) {
      res.status(404).json({ error: 'Fiche abonnement introuvable.' });
      return;
    }

    const { profile_id, payment_method_id, payment_phone, payment_reference, payment_proof_image } =
      req.body ?? {};
    const cleanPhone = typeof payment_phone === 'string' ? payment_phone.trim() : '';
    const cleanRef = typeof payment_reference === 'string' ? payment_reference.trim() : '';
    const hasImagePayload =
      typeof payment_proof_image === 'string' && payment_proof_image.trim().length > 0;

    let resolvedMethod: PaymentMethod | null = null;
    if (payment_method_id !== undefined && payment_method_id !== null && Number(payment_method_id) > 0) {
      const pmRow = db
        .prepare('SELECT * FROM payment_methods WHERE id = ? AND active = 1 LIMIT 1')
        .get(Number(payment_method_id)) as Record<string, unknown> | undefined;
      if (!pmRow) {
        res.status(400).json({ error: 'Méthode de paiement sélectionnée invalide.' });
        return;
      }
      resolvedMethod = serializePaymentMethod(pmRow);
    } else if (sub.payment_method_id) {
      const pmRow = db
        .prepare('SELECT * FROM payment_methods WHERE id = ? LIMIT 1')
        .get(sub.payment_method_id) as Record<string, unknown> | undefined;
      if (pmRow) resolvedMethod = serializePaymentMethod(pmRow);
    }

    const methodType: PaymentMethodType = resolvedMethod?.type || sub.payment_method_type || 'mobile_money';
    const methodLabel = resolvedMethod
      ? `${resolvedMethod.provider_name}${resolvedMethod.network_or_chain ? ` (${resolvedMethod.network_or_chain})` : ''}`
      : sub.payment_method || 'Mobile Money';

    if (cleanRef.length < 3 && !hasImagePayload) {
      res.status(400).json({
        error: 'Veuillez fournir une référence / TXID (min. 3 car.) ou importer une capture d’écran.',
      });
      return;
    }

    if (methodType === 'mobile_money') {
      if (cleanPhone.length > 0 && cleanPhone.replace(/[^0-9]/g, '').length < 6) {
        res.status(400).json({ error: 'Numéro expéditeur Mobile Money invalide (min. 6 chiffres).' });
        return;
      }
      if (!hasImagePayload && cleanPhone.replace(/[^0-9]/g, '').length < 6) {
        res.status(400).json({
          error: 'Numéro expéditeur Mobile Money requis avec la référence (ou importez une capture).',
        });
        return;
      }
    }

    let nextProfileId = sub.profile_id;
    let nextProfileName = sub.profile_name;
    let nextMaxMaster = sub.max_master_accounts;
    let nextMaxClient = sub.max_client_accounts;
    let nextDuration = sub.duration_days;
    let nextAmount = sub.amount;
    let nextCurrency = sub.currency;

    if (profile_id !== undefined && profile_id !== null && Number(profile_id) > 0) {
      const pRow = db
        .prepare('SELECT * FROM subscription_profiles WHERE id = ? AND active = 1 LIMIT 1')
        .get(Number(profile_id)) as Record<string, unknown> | undefined;
      if (!pRow) {
        res.status(400).json({ error: 'Profil d’abonnement sélectionné invalide.' });
        return;
      }
      const p = serializeProfile(pRow);
      nextProfileId = p.id;
      nextProfileName = p.name;
      nextMaxMaster = p.max_master_accounts;
      nextMaxClient = p.max_client_accounts;
      nextDuration = p.duration_days;
      nextAmount = p.price;
      nextCurrency = p.currency;
    }

    let newProofFilename = '';
    if (hasImagePayload) {
      try {
        newProofFilename = savePaymentProofBase64(payment_proof_image).filename;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Capture de paiement invalide.',
        });
        return;
      }
    }

    const oldProofPath = String(subRow.payment_proof_path || '');
    const finalProofPath = newProofFilename || oldProofPath;
    const nextSubStatus: SubscriptionStatus =
      sub.subscription_status === 'active' ? 'active' : 'pending_payment';

    db.prepare(
      `UPDATE subscriptions
       SET profile_id = ?, profile_name = ?, max_master_accounts = ?, max_client_accounts = ?,
           duration_days = ?, amount = ?, currency = ?,
           payment_method_id = ?, payment_method_type = ?, payment_method = ?,
           payment_phone = ?, payment_reference = ?, payment_proof_path = ?,
           payment_status = 'pending', subscription_status = ?, updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(
      nextProfileId,
      nextProfileName,
      nextMaxMaster,
      nextMaxClient,
      nextDuration,
      nextAmount,
      nextCurrency,
      resolvedMethod?.id ?? sub.payment_method_id,
      methodType,
      methodLabel,
      cleanPhone,
      cleanRef,
      finalProofPath,
      nextSubStatus,
      u.id
    );

    if (newProofFilename && oldProofPath && oldProofPath !== newProofFilename) {
      deletePaymentProofFile(oldProofPath);
    }

    addLog({
      ownerUserId: u.id,
      level: 'INFO',
      category: 'AUTH',
      actor: u.name,
      message: `Nouveau justificatif soumis (${methodLabel} · ${cleanRef || 'Capture jointe'})`,
      details: `Profil : ${nextProfileName} · Expéditeur : ${cleanPhone || 'N/A'} · En attente de validation`,
    });

    const updated = syncAndGetUserSubscription(u.id);
    res.json({ subscription: updated, usage: getUserAccountUsage(u.id) });
  }
);

// Protected payment proof image viewer (Super Admin or owning subscriber only)
app.get('/api/payment-proofs/:subscriptionId', requireAuth, (req: AuthedRequest, res) => {
  const subId = Number(req.params.subscriptionId);
  const row = db
    .prepare('SELECT id, user_id, payment_proof_path FROM subscriptions WHERE id = ? LIMIT 1')
    .get(subId) as { id: number; user_id: number; payment_proof_path: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Souscription introuvable.' });
    return;
  }
  if (req.user!.role !== 'super_admin' && Number(row.user_id) !== req.user!.id) {
    res.status(403).json({ error: 'Accès non autorisé à ce justificatif.' });
    return;
  }
  if (!row.payment_proof_path || !row.payment_proof_path.trim()) {
    res.status(404).json({ error: 'Aucune capture de paiement enregistrée.' });
    return;
  }

  const proofsDir = getPaymentProofsDir();
  const safeName = path.basename(row.payment_proof_path.trim());
  const resolved = path.resolve(proofsDir, safeName);
  if (!resolved.startsWith(proofsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Fichier de capture introuvable.' });
    return;
  }

  const buf = fs.readFileSync(resolved);
  const detected = detectImageType(buf);
  res.setHeader('Content-Type', detected?.mime || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.send(buf);
});

// ================= SUPER ADMIN SAAS MANAGEMENT =================
app.get('/api/admin/profiles', requireAuth, requireRoles('super_admin'), (_req, res) => {
  const profiles = (
    db.prepare('SELECT * FROM subscription_profiles ORDER BY sort_order ASC, id ASC').all() as Record<
      string,
      unknown
    >[]
  ).map(serializeProfile);
  res.json({ profiles });
});

app.post('/api/admin/profiles', requireAuth, requireRoles('super_admin'), (req, res) => {
  const {
    name,
    description = '',
    max_master_accounts = 1,
    max_client_accounts = 5,
    duration_days = 30,
    price = 0,
    currency = 'USD',
    active = true,
    sort_order = 0,
  } = req.body ?? {};

  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Nom du profil requis (min. 2 caractères).' });
    return;
  }
  const maxM = Math.max(0, Math.round(Number(max_master_accounts)));
  const maxC = Math.max(0, Math.round(Number(max_client_accounts)));
  const days = Math.max(1, Math.round(Number(duration_days)));
  const numPrice = Math.max(0, Number(price) || 0);
  const cleanCurrency = String(currency || 'USD').trim().toUpperCase().slice(0, 8) || 'USD';

  const info = db
    .prepare(
      `INSERT INTO subscription_profiles (
        name, description, max_master_accounts, max_client_accounts, duration_days, price, currency, active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      name.trim(),
      String(description || '').trim(),
      maxM,
      maxC,
      days,
      numPrice,
      cleanCurrency,
      active ? 1 : 0,
      Math.round(Number(sort_order) || 0)
    );

  const created = db
    .prepare('SELECT * FROM subscription_profiles WHERE id = ?')
    .get(info.lastInsertRowid) as Record<string, unknown>;
  scheduleLocalConfigSync((req as AuthedRequest).user?.id || 1, {
    includePlatform: true,
    actorName: (req as AuthedRequest).user?.name,
  });
  res.status(201).json({ profile: serializeProfile(created) });
});

app.patch('/api/admin/profiles/:id', requireAuth, requireRoles('super_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM subscription_profiles WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Profil d’abonnement introuvable.' });
    return;
  }

  const {
    name,
    description,
    max_master_accounts,
    max_client_accounts,
    duration_days,
    price,
    currency,
    active,
    sort_order,
  } = req.body ?? {};

  const nextName = typeof name === 'string' && name.trim().length >= 2 ? name.trim() : String(existing.name);
  const nextDesc =
    description !== undefined ? String(description).trim() : String(existing.description || '');
  const nextMaxM =
    max_master_accounts !== undefined && Number.isFinite(Number(max_master_accounts))
      ? Math.max(0, Math.round(Number(max_master_accounts)))
      : Number(existing.max_master_accounts);
  const nextMaxC =
    max_client_accounts !== undefined && Number.isFinite(Number(max_client_accounts))
      ? Math.max(0, Math.round(Number(max_client_accounts)))
      : Number(existing.max_client_accounts);
  const nextDays =
    duration_days !== undefined && Number.isFinite(Number(duration_days))
      ? Math.max(1, Math.round(Number(duration_days)))
      : Number(existing.duration_days);
  const nextPrice =
    price !== undefined && Number.isFinite(Number(price))
      ? Math.max(0, Number(price))
      : Number(existing.price);
  const nextCurrency =
    typeof currency === 'string' && currency.trim()
      ? currency.trim().toUpperCase().slice(0, 8)
      : String(existing.currency);
  const nextActive = active !== undefined ? (active ? 1 : 0) : Number(existing.active);
  const nextSort =
    sort_order !== undefined && Number.isFinite(Number(sort_order))
      ? Math.round(Number(sort_order))
      : Number(existing.sort_order ?? 0);

  db.prepare(
    `UPDATE subscription_profiles
     SET name = ?, description = ?, max_master_accounts = ?, max_client_accounts = ?,
         duration_days = ?, price = ?, currency = ?, active = ?, sort_order = ?
     WHERE id = ?`
  ).run(nextName, nextDesc, nextMaxM, nextMaxC, nextDays, nextPrice, nextCurrency, nextActive, nextSort, id);

  const updated = db
    .prepare('SELECT * FROM subscription_profiles WHERE id = ?')
    .get(id) as Record<string, unknown>;
  scheduleLocalConfigSync((req as AuthedRequest).user?.id || 1, {
    includePlatform: true,
    actorName: (req as AuthedRequest).user?.name,
  });
  res.json({ profile: serializeProfile(updated) });
});

app.delete('/api/admin/profiles/:id', requireAuth, requireRoles('super_admin'), (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM subscription_profiles WHERE id = ?').run(id);
  scheduleLocalConfigSync((req as AuthedRequest).user?.id || 1, {
    includePlatform: true,
    actorName: (req as AuthedRequest).user?.name,
  });
  res.json({ ok: true });
});

app.get('/api/admin/payment-methods', requireAuth, requireRoles('super_admin'), (_req, res) => {
  res.json({ paymentMethods: listPaymentMethods(false) });
});

app.post('/api/admin/payment-methods', requireAuth, requireRoles('super_admin'), (req, res) => {
  const {
    type = 'mobile_money',
    provider_name,
    network_or_chain = '',
    account_number,
    account_holder = '',
    instructions = '',
    active = true,
    sort_order = 0,
  } = req.body ?? {};

  if (type !== 'mobile_money' && type !== 'crypto') {
    res.status(400).json({ error: 'Type de méthode invalide (mobile_money ou crypto).' });
    return;
  }
  if (typeof provider_name !== 'string' || provider_name.trim().length < 2) {
    res.status(400).json({ error: 'Nom du fournisseur / crypto requis (min. 2 caractères).' });
    return;
  }
  if (typeof account_number !== 'string' || account_number.trim().length < 3) {
    res.status(400).json({ error: 'Numéro de réception ou adresse wallet requis.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO payment_methods (
        type, provider_name, network_or_chain, account_number, account_holder, instructions, active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      type,
      provider_name.trim(),
      String(network_or_chain || '').trim(),
      account_number.trim(),
      String(account_holder || '').trim(),
      String(instructions || '').trim(),
      active ? 1 : 0,
      Math.round(Number(sort_order) || 0)
    );

  const created = db
    .prepare('SELECT * FROM payment_methods WHERE id = ?')
    .get(info.lastInsertRowid) as Record<string, unknown>;
  scheduleLocalConfigSync((req as AuthedRequest).user?.id || 1, {
    includePlatform: true,
    actorName: (req as AuthedRequest).user?.name,
  });
  res.status(201).json({ paymentMethod: serializePaymentMethod(created) });
});

app.patch('/api/admin/payment-methods/:id', requireAuth, requireRoles('super_admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Méthode de paiement introuvable.' });
    return;
  }

  const {
    type,
    provider_name,
    network_or_chain,
    account_number,
    account_holder,
    instructions,
    active,
    sort_order,
  } = req.body ?? {};

  const nextType: PaymentMethodType =
    type === 'crypto' || type === 'mobile_money'
      ? type
      : (existing.type as PaymentMethodType);
  const nextProvider =
    typeof provider_name === 'string' && provider_name.trim().length >= 2
      ? provider_name.trim()
      : String(existing.provider_name);
  const nextNetwork =
    network_or_chain !== undefined
      ? String(network_or_chain).trim()
      : String(existing.network_or_chain || '');
  const nextNumber =
    typeof account_number === 'string' && account_number.trim().length >= 3
      ? account_number.trim()
      : String(existing.account_number);
  const nextHolder =
    account_holder !== undefined ? String(account_holder).trim() : String(existing.account_holder || '');
  const nextInstructions =
    instructions !== undefined ? String(instructions).trim() : String(existing.instructions || '');
  const nextActive = active !== undefined ? (active ? 1 : 0) : Number(existing.active);
  const nextSort =
    sort_order !== undefined && Number.isFinite(Number(sort_order))
      ? Math.round(Number(sort_order))
      : Number(existing.sort_order ?? 0);

  db.prepare(
    `UPDATE payment_methods
     SET type = ?, provider_name = ?, network_or_chain = ?, account_number = ?,
         account_holder = ?, instructions = ?, active = ?, sort_order = ?
     WHERE id = ?`
  ).run(
    nextType,
    nextProvider,
    nextNetwork,
    nextNumber,
    nextHolder,
    nextInstructions,
    nextActive,
    nextSort,
    id
  );

  const updated = db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(id) as Record<string, unknown>;
  scheduleLocalConfigSync((req as AuthedRequest).user?.id || 1, {
    includePlatform: true,
    actorName: (req as AuthedRequest).user?.name,
  });
  res.json({ paymentMethod: serializePaymentMethod(updated) });
});

app.delete('/api/admin/payment-methods/:id', requireAuth, requireRoles('super_admin'), (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM payment_methods WHERE id = ?').run(id);
  scheduleLocalConfigSync((req as AuthedRequest).user?.id || 1, {
    includePlatform: true,
    actorName: (req as AuthedRequest).user?.name,
  });
  res.json({ ok: true });
});

app.get('/api/admin/settings', requireAuth, requireRoles('super_admin'), (_req, res) => {
  res.json({ paymentSettings: getPlatformSettings() });
});

// ================= SUPER ADMIN: AGENT SKILL & EVOLUTION LOG =================
const ALLOWED_AGENT_SKILL_CATEGORIES = new Set([
  'mt5_bridge',
  'protection',
  'security',
  'interface',
  'architecture',
]);
const ALLOWED_AGENT_SKILL_STATUSES = new Set(['done', 'in_progress', 'planned']);

app.get('/api/admin/agent-skill', requireAuth, requireRoles('super_admin'), (_req, res) => {
  try {
    const tasks = listAgentSkillTasks();
    const doc = syncAgentSkillMarkdownFile();
    res.json({
      skill_name: 'account-manager-mam',
      skill_path: 'skills/account-manager-mam/SKILL.md',
      document: doc.content,
      updated_at: doc.updatedAt,
      tasks,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Impossible de lire le fichier Agent Skill.',
    });
  }
});

app.post('/api/admin/agent-skill/tasks', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const body = req.body ?? {};
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
  const version = typeof body.version === 'string' && body.version.trim() ? body.version.trim().slice(0, 24) : '3.60';
  const impactArea = typeof body.impact_area === 'string' ? body.impact_area.trim().slice(0, 120) : '';
  const category = typeof body.category === 'string' ? body.category.trim() : 'architecture';
  const status = typeof body.status === 'string' ? body.status.trim() : 'done';
  const completedAt = typeof body.completed_at === 'string' ? body.completed_at.trim() : undefined;

  if (!title || title.length > 160) {
    res.status(400).json({ error: 'Le titre de la tâche est requis (1 à 160 caractères).' });
    return;
  }
  if (!summary || summary.length > 2000) {
    res.status(400).json({ error: 'Le résumé de la tâche est requis (1 à 2000 caractères).' });
    return;
  }
  if (!ALLOWED_AGENT_SKILL_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Catégorie de tâche invalide.' });
    return;
  }
  if (!ALLOWED_AGENT_SKILL_STATUSES.has(status)) {
    res.status(400).json({ error: 'Statut de tâche invalide.' });
    return;
  }

  try {
    const task = createAgentSkillTask({
      version,
      title,
      category: category as 'mt5_bridge' | 'protection' | 'security' | 'interface' | 'architecture',
      summary,
      impact_area: impactArea,
      status: status as 'done' | 'in_progress' | 'planned',
      completed_at: completedAt,
      created_by: req.user?.name || 'Super Admin',
    });
    const doc = getAgentSkillDocument();
    res.status(201).json({
      task,
      document: doc.content,
      updated_at: doc.updatedAt,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur lors de la création de la tâche.',
    });
  }
});

app.put('/api/admin/agent-skill/tasks/:id', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant de tâche invalide.' });
    return;
  }
  const body = req.body ?? {};
  const patch: Record<string, unknown> = {};
  if (body.title !== undefined) {
    const t = typeof body.title === 'string' ? body.title.trim() : '';
    if (!t || t.length > 160) {
      res.status(400).json({ error: 'Le titre doit contenir entre 1 et 160 caractères.' });
      return;
    }
    patch.title = t;
  }
  if (body.summary !== undefined) {
    const s = typeof body.summary === 'string' ? body.summary.trim() : '';
    if (!s || s.length > 2000) {
      res.status(400).json({ error: 'Le résumé doit contenir entre 1 et 2000 caractères.' });
      return;
    }
    patch.summary = s;
  }
  if (body.version !== undefined) {
    const v = typeof body.version === 'string' ? body.version.trim().slice(0, 24) : '';
    if (v) patch.version = v;
  }
  if (body.impact_area !== undefined) {
    patch.impact_area = typeof body.impact_area === 'string' ? body.impact_area.trim().slice(0, 120) : '';
  }
  if (body.category !== undefined) {
    if (typeof body.category !== 'string' || !ALLOWED_AGENT_SKILL_CATEGORIES.has(body.category)) {
      res.status(400).json({ error: 'Catégorie invalide.' });
      return;
    }
    patch.category = body.category;
  }
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !ALLOWED_AGENT_SKILL_STATUSES.has(body.status)) {
      res.status(400).json({ error: 'Statut invalide.' });
      return;
    }
    patch.status = body.status;
  }
  if (body.completed_at !== undefined && typeof body.completed_at === 'string') {
    patch.completed_at = body.completed_at.trim();
  }

  try {
    const updated = updateAgentSkillTask(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Tâche Agent Skill introuvable.' });
      return;
    }
    const doc = getAgentSkillDocument();
    res.json({ task: updated, document: doc.content, updated_at: doc.updatedAt });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur lors de la mise à jour de la tâche.',
    });
  }
});

app.delete('/api/admin/agent-skill/tasks/:id', requireAuth, requireRoles('super_admin'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant de tâche invalide.' });
    return;
  }
  try {
    const deleted = deleteAgentSkillTask(id);
    if (!deleted) {
      res.status(404).json({ error: 'Tâche Agent Skill introuvable.' });
      return;
    }
    const doc = getAgentSkillDocument();
    res.json({ ok: true, document: doc.content, updated_at: doc.updatedAt });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur lors de la suppression de la tâche.',
    });
  }
});

app.put('/api/admin/agent-skill/document', requireAuth, requireRoles('super_admin'), (req, res) => {
  const content = typeof req.body?.document === 'string' ? req.body.document : '';
  if (!content.trim() || content.length > 200_000) {
    res.status(400).json({ error: 'Le document SKILL.md doit être un texte valide (max 200 Ko).' });
    return;
  }
  try {
    const saved = saveAgentSkillDocument(content);
    res.json({ ok: true, document: saved.content, updated_at: saved.updatedAt });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de SKILL.md.',
    });
  }
});

app.get('/api/admin/agent-skill/export', requireAuth, requireRoles('super_admin'), (_req, res) => {
  try {
    const doc = syncAgentSkillMarkdownFile();
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="SKILL.md"');
    res.send(doc.content);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur lors de l’export SKILL.md.',
    });
  }
});

app.put('/api/admin/settings', requireAuth, requireRoles('super_admin'), (req, res) => {
  const { mobile_money_network, mobile_money_number, mobile_money_name, payment_instructions } =
    req.body ?? {};
  const paymentSettings = savePlatformSettings({
    mobile_money_network,
    mobile_money_number,
    mobile_money_name,
    payment_instructions,
  });
  scheduleLocalConfigSync((req as AuthedRequest).user?.id || 1, {
    includePlatform: true,
    actorName: (req as AuthedRequest).user?.name,
  });
  res.json({ paymentSettings });
});

function buildSubscriberDirectoryItem(userRow: DbUser): SubscriberDirectoryItem | null {
  const sub = syncAndGetUserSubscription(userRow.id);
  if (!sub) return null;
  return {
    user: serializeUser(userRow),
    subscription: sub,
    usage: getUserAccountUsage(userRow.id),
  };
}

app.get('/api/admin/subscribers', requireAuth, requireRoles('super_admin'), (_req, res) => {
  const users = db
    .prepare("SELECT * FROM users WHERE role = 'master_trader' ORDER BY id DESC")
    .all() as DbUser[];

  const subscribers: SubscriberDirectoryItem[] = [];
  for (const u of users) {
    // Ensure a subscription record exists for any master_trader row
    let sub = syncAndGetUserSubscription(u.id);
    if (!sub) {
      const mat = u.matricule || generateUniqueMatricule('AM-26');
      db.prepare(
        `INSERT INTO subscriptions (user_id, profile_name, matricule, max_master_accounts, max_client_accounts, duration_days, payment_status, subscription_status)
         VALUES (?, 'Personnalisé', ?, 1, 5, 30, 'pending', 'pending_payment')`
      ).run(u.id, mat);
      sub = syncAndGetUserSubscription(u.id);
    }
    if (sub) {
      subscribers.push({
        user: serializeUser(u),
        subscription: sub,
        usage: getUserAccountUsage(u.id),
      });
    }
  }
  res.json({ subscribers });
});

app.post('/api/admin/subscribers', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const {
    name,
    email,
    phone = '',
    password,
    matricule,
    profile_id,
    profile_name = 'Personnalisé',
    max_master_accounts = 1,
    max_client_accounts = 5,
    duration_days = 30,
    amount = 0,
    currency = 'USD',
    payment_phone = '',
    payment_reference = '',
    payment_status = 'pending',
    subscription_status = 'pending_payment',
    notes = '',
  } = req.body ?? {};

  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Nom du Trader Maître requis.' });
    return;
  }
  if (typeof email !== 'string' || !email.includes('@')) {
    res.status(400).json({ error: 'E-mail valide requis.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Mot de passe requis (min. 8 caractères).' });
    return;
  }

  const cleanEmail = email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(cleanEmail)) {
    res.status(409).json({ error: 'Cet e-mail est déjà utilisé.' });
    return;
  }

  const cleanMatricule =
    typeof matricule === 'string' && matricule.trim()
      ? matricule.trim().toUpperCase()
      : generateUniqueMatricule('AM-26');

  if (
    db.prepare('SELECT id FROM users WHERE matricule = ? LIMIT 1').get(cleanMatricule) ||
    db.prepare('SELECT id FROM subscriptions WHERE matricule = ? LIMIT 1').get(cleanMatricule)
  ) {
    res.status(409).json({ error: 'Ce matricule est déjà attribué à un autre utilisateur.' });
    return;
  }

  const validPayStatuses: PaymentStatus[] = ['pending', 'paid', 'rejected'];
  const validSubStatuses: SubscriptionStatus[] = ['pending_payment', 'active', 'expired', 'suspended'];
  const payStat: PaymentStatus = validPayStatuses.includes(payment_status) ? payment_status : 'pending';
  const subStat: SubscriptionStatus = validSubStatuses.includes(subscription_status)
    ? subscription_status
    : 'pending_payment';

  const days = Math.max(1, Math.round(Number(duration_days) || 30));
  const now = new Date();
  const startsAt = subStat === 'active' ? formatSqlUtc(now) : null;
  const expiresAt =
    subStat === 'active' ? formatSqlUtc(new Date(now.getTime() + days * 86_400_000)) : null;

  let resolvedProfileId: number | null = profile_id ? Number(profile_id) : null;
  let resolvedProfileName = String(profile_name || 'Personnalisé').trim() || 'Personnalisé';
  if (resolvedProfileId) {
    const pRow = db
      .prepare('SELECT id, name FROM subscription_profiles WHERE id = ? LIMIT 1')
      .get(resolvedProfileId) as { id: number; name: string } | undefined;
    if (pRow) {
      resolvedProfileName = pRow.name;
    } else {
      resolvedProfileId = null;
    }
  }

  const createTx = db.transaction(() => {
    const uInfo = db
      .prepare(
        `INSERT INTO users (matricule, name, email, phone, password_hash, role, active)
         VALUES (?, ?, ?, ?, ?, 'master_trader', 1)`
      )
      .run(cleanMatricule, name.trim(), cleanEmail, String(phone || '').trim(), hashPassword(password));

    const userId = Number(uInfo.lastInsertRowid);
    db.prepare(
      `INSERT INTO subscriptions (
        user_id, profile_id, profile_name, matricule,
        max_master_accounts, max_client_accounts, duration_days, amount, currency,
        payment_method, payment_phone, payment_reference, payment_status,
        validated_by, validated_by_name, validated_at,
        subscription_status, starts_at, expires_at, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Mobile Money', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      resolvedProfileId,
      resolvedProfileName,
      cleanMatricule,
      Math.max(0, Math.round(Number(max_master_accounts) || 0)),
      Math.max(0, Math.round(Number(max_client_accounts) || 0)),
      days,
      Math.max(0, Number(amount) || 0),
      String(currency || 'USD').trim().toUpperCase().slice(0, 8) || 'USD',
      String(payment_phone || '').trim(),
      String(payment_reference || '').trim(),
      payStat,
      payStat === 'paid' ? req.user!.id : null,
      payStat === 'paid' ? req.user!.name : null,
      payStat === 'paid' ? formatSqlUtc(now) : null,
      subStat,
      startsAt,
      expiresAt,
      String(notes || '').trim()
    );
    return userId;
  });

  const userId = createTx();
  const createdUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
  res.status(201).json({ subscriber: buildSubscriberDirectoryItem(createdUser) });
});

app.patch('/api/admin/subscribers/:userId', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const userId = Number(req.params.userId);
  const existingUser = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'master_trader' LIMIT 1")
    .get(userId) as DbUser | undefined;
  if (!existingUser) {
    res.status(404).json({ error: 'Abonné Trader Maître introuvable.' });
    return;
  }
  const existingSub = syncAndGetUserSubscription(userId);
  if (!existingSub) {
    res.status(404).json({ error: 'Abonnement introuvable.' });
    return;
  }

  const {
    matricule,
    name,
    email,
    phone,
    active,
    profile_id,
    profile_name,
    max_master_accounts,
    max_client_accounts,
    duration_days,
    amount,
    currency,
    payment_phone,
    payment_reference,
    payment_status,
    subscription_status,
    expires_at,
    notes,
  } = req.body ?? {};

  const nextMatricule =
    typeof matricule === 'string' && matricule.trim()
      ? matricule.trim().toUpperCase()
      : existingSub.matricule;
  const nextName = typeof name === 'string' && name.trim().length >= 2 ? name.trim() : existingUser.name;
  const nextEmail =
    typeof email === 'string' && email.includes('@')
      ? email.trim().toLowerCase()
      : existingUser.email;
  const nextPhone = typeof phone === 'string' ? phone.trim() : existingUser.phone;
  const nextActive = active !== undefined ? (active ? 1 : 0) : existingUser.active;

  if (nextEmail !== existingUser.email) {
    const dupEmail = db
      .prepare('SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1')
      .get(nextEmail, userId);
    if (dupEmail) {
      res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée par un autre compte.' });
      return;
    }
  }
  if (nextMatricule !== existingSub.matricule) {
    const dupMat = db
      .prepare('SELECT id FROM users WHERE matricule = ? AND id != ? LIMIT 1')
      .get(nextMatricule, userId);
    if (dupMat) {
      res.status(409).json({ error: 'Ce matricule est déjà utilisé par un autre abonné.' });
      return;
    }
  }

  const validPayStatuses: PaymentStatus[] = ['pending', 'paid', 'rejected'];
  const validSubStatuses: SubscriptionStatus[] = ['pending_payment', 'active', 'expired', 'suspended'];
  const nextPayStatus: PaymentStatus = validPayStatuses.includes(payment_status)
    ? payment_status
    : existingSub.payment_status;
  const nextSubStatus: SubscriptionStatus = validSubStatuses.includes(subscription_status)
    ? subscription_status
    : existingSub.subscription_status;

  const nextDays =
    duration_days !== undefined && Number.isFinite(Number(duration_days))
      ? Math.max(1, Math.round(Number(duration_days)))
      : existingSub.duration_days;

  let nextStartsAt = existingSub.starts_at;
  let nextExpiresAt =
    expires_at === null || expires_at === ''
      ? null
      : typeof expires_at === 'string'
        ? expires_at.trim()
        : existingSub.expires_at;

  if (nextSubStatus === 'active' && !nextExpiresAt) {
    const now = new Date();
    nextStartsAt = nextStartsAt || formatSqlUtc(now);
    nextExpiresAt = formatSqlUtc(new Date(now.getTime() + nextDays * 86_400_000));
  }

  let nextValidatedBy = existingSub.validated_by;
  let nextValidatedByName = existingSub.validated_by_name;
  let nextValidatedAt = existingSub.validated_at;
  if (nextPayStatus === 'paid' && existingSub.payment_status !== 'paid') {
    nextValidatedBy = req.user!.id;
    nextValidatedByName = req.user!.name;
    nextValidatedAt = formatSqlUtc(new Date());
  }

  const updateTx = db.transaction(() => {
    db.prepare('UPDATE users SET matricule = ?, name = ?, email = ?, phone = ?, active = ? WHERE id = ?').run(
      nextMatricule,
      nextName,
      nextEmail,
      nextPhone,
      nextActive,
      userId
    );
    if (nextActive === 0) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }

    db.prepare(
      `UPDATE subscriptions
       SET matricule = ?,
           profile_id = ?,
           profile_name = ?,
           max_master_accounts = ?,
           max_client_accounts = ?,
           duration_days = ?,
           amount = ?,
           currency = ?,
           payment_phone = ?,
           payment_reference = ?,
           payment_status = ?,
           validated_by = ?,
           validated_by_name = ?,
           validated_at = ?,
           subscription_status = ?,
           starts_at = ?,
           expires_at = ?,
           notes = ?,
           updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(
      nextMatricule,
      profile_id !== undefined ? (profile_id ? Number(profile_id) : null) : existingSub.profile_id,
      typeof profile_name === 'string' && profile_name.trim()
        ? profile_name.trim()
        : existingSub.profile_name,
      max_master_accounts !== undefined && Number.isFinite(Number(max_master_accounts))
        ? Math.max(0, Math.round(Number(max_master_accounts)))
        : existingSub.max_master_accounts,
      max_client_accounts !== undefined && Number.isFinite(Number(max_client_accounts))
        ? Math.max(0, Math.round(Number(max_client_accounts)))
        : existingSub.max_client_accounts,
      nextDays,
      amount !== undefined && Number.isFinite(Number(amount))
        ? Math.max(0, Number(amount))
        : existingSub.amount,
      typeof currency === 'string' && currency.trim()
        ? currency.trim().toUpperCase().slice(0, 8)
        : existingSub.currency,
      typeof payment_phone === 'string' ? payment_phone.trim() : existingSub.payment_phone,
      typeof payment_reference === 'string' ? payment_reference.trim() : existingSub.payment_reference,
      nextPayStatus,
      nextValidatedBy,
      nextValidatedByName,
      nextValidatedAt,
      nextSubStatus,
      nextStartsAt,
      nextExpiresAt,
      typeof notes === 'string' ? notes.trim() : existingSub.notes,
      userId
    );
  });

  updateTx();
  broadcastSnapshot(userId);

  const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
  res.json({ subscriber: buildSubscriberDirectoryItem(updatedUser) });
});

app.post(
  '/api/admin/subscribers/:userId/validate-payment',
  requireAuth,
  requireRoles('super_admin'),
  (req: AuthedRequest, res) => {
    const userId = Number(req.params.userId);
    const existingUser = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'master_trader' LIMIT 1")
      .get(userId) as DbUser | undefined;
    if (!existingUser) {
      res.status(404).json({ error: 'Abonné introuvable.' });
      return;
    }

    const sub = syncAndGetUserSubscription(userId);
    if (!sub) {
      res.status(404).json({ error: 'Fiche abonnement introuvable.' });
      return;
    }

    const { action, notes } = req.body ?? {};
    const now = new Date();
    const nowSql = formatSqlUtc(now);
    const nextNotes = typeof notes === 'string' ? notes.trim() : sub.notes;

    if (action === 'approve') {
      const currentExpMs = parseSqlUtcMs(sub.expires_at);
      const baseMs =
        sub.subscription_status === 'active' && currentExpMs > now.getTime()
          ? currentExpMs
          : now.getTime();
      const newExpiresSql = formatSqlUtc(new Date(baseMs + Math.max(1, sub.duration_days) * 86_400_000));
      const startsSql = sub.starts_at || nowSql;

      db.prepare(
        `UPDATE subscriptions
         SET payment_status = 'paid',
             subscription_status = 'active',
             validated_by = ?,
             validated_by_name = ?,
             validated_at = ?,
             starts_at = ?,
             expires_at = ?,
             notes = ?,
             updated_at = datetime('now')
         WHERE user_id = ?`
      ).run(req.user!.id, req.user!.name, nowSql, startsSql, newExpiresSql, nextNotes, userId);

      addLog({
        ownerUserId: userId,
        level: 'SUCCESS',
        category: 'AUTH',
        actor: req.user!.name,
        message: `Paiement Mobile Money validé (${sub.payment_reference || 'Manuel'}) — Abonnement activé jusqu'au ${newExpiresSql}`,
      });
    } else if (action === 'reject') {
      db.prepare(
        `UPDATE subscriptions
         SET payment_status = 'rejected',
             subscription_status = 'suspended',
             validated_by = ?,
             validated_by_name = ?,
             validated_at = ?,
             notes = ?,
             updated_at = datetime('now')
         WHERE user_id = ?`
      ).run(req.user!.id, req.user!.name, nowSql, nextNotes, userId);

      addLog({
        ownerUserId: userId,
        level: 'WARN',
        category: 'AUTH',
        actor: req.user!.name,
        message: `Paiement Mobile Money rejeté pour ${sub.matricule} (${sub.payment_reference || 'N/A'})`,
      });
    } else if (action === 'suspend') {
      db.prepare(
        `UPDATE subscriptions
         SET subscription_status = 'suspended',
             notes = ?,
             updated_at = datetime('now')
         WHERE user_id = ?`
      ).run(nextNotes, userId);
    } else if (action === 'reactivate') {
      const currentExpMs = parseSqlUtcMs(sub.expires_at);
      const newExpiresSql =
        currentExpMs > now.getTime()
          ? sub.expires_at!
          : formatSqlUtc(new Date(now.getTime() + Math.max(1, sub.duration_days) * 86_400_000));
      db.prepare(
        `UPDATE subscriptions
         SET payment_status = 'paid',
             subscription_status = 'active',
             validated_by = COALESCE(validated_by, ?),
             validated_by_name = COALESCE(validated_by_name, ?),
             validated_at = COALESCE(validated_at, ?),
             starts_at = COALESCE(starts_at, ?),
             expires_at = ?,
             notes = ?,
             updated_at = datetime('now')
         WHERE user_id = ?`
      ).run(req.user!.id, req.user!.name, nowSql, nowSql, newExpiresSql, nextNotes, userId);
    } else {
      res.status(400).json({ error: 'Action de validation invalide.' });
      return;
    }
    scheduleLocalConfigSync(userId, { actorName: req.user?.name });

    broadcastSnapshot(userId);
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
    res.json({ subscriber: buildSubscriberDirectoryItem(updatedUser) });
  }
);

app.delete('/api/admin/subscribers/:userId', requireAuth, requireRoles('super_admin'), (req, res) => {
  const userId = Number(req.params.userId);
  const existingUser = db
    .prepare("SELECT id FROM users WHERE id = ? AND role = 'master_trader' LIMIT 1")
    .get(userId);
  if (!existingUser) {
    res.status(404).json({ error: 'Abonné introuvable.' });
    return;
  }
  const subRow = db
    .prepare('SELECT payment_proof_path FROM subscriptions WHERE user_id = ? LIMIT 1')
    .get(userId) as { payment_proof_path?: string } | undefined;
  deletePaymentProofFile(subRow?.payment_proof_path);
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ ok: true });
});

// ================= DASHBOARD STATE (ISOLATED PER OWNER) =================
app.get('/api/state', requireAuth, requireActiveSubscription, (req: AuthedRequest, res) => {
  res.json(getFullStateSnapshot(req.user!.id, req.user!.role));
});

// ================= MT5 ACCOUNTS ROUTES (OWNER-SCOPED + QUOTA ENFORCED) =================
app.post(
  '/api/accounts',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const {
      role = 'client',
      label,
      login,
      password,
      server: brokerServer,
      lot_mode = 'proportional',
      lot_value = 1.0,
      max_lot = 10.0,
      risk_basis = 'equity',
      investor_risk_level = 1.0,
      direct_copy_selected = true,
      telegram_enabled = true,
      bridge_token_validity_mode = 'unlimited',
      bridge_token_validity_days,
      bridge_token_expires_at,
      daily_profit_limit_enabled = false,
      daily_profit_limit_mode = 'amount',
      daily_profit_limit_value = 0,
      daily_profit_limit_action = 'close_and_block',
      daily_drawdown_mode,
      daily_drawdown_enabled = false,
      daily_drawdown_percent = 0,
      daily_drawdown_action = 'close_and_block',
      master_be_enabled = false,
      master_be_trigger_mode = 'pips',
      master_be_trigger_value = 20,
      master_be_offset_pips = 2,
      master_trailing_enabled = false,
      master_trailing_mode = 'percent',
      master_trailing_activation_mode = 'pips',
      master_trailing_activation_value = 30,
      master_trailing_value = 50,
      global_fallback_enabled = true,
    } = req.body ?? {};

    if (!['master', 'client'].includes(role)) {
      res.status(400).json({ error: 'Rôle de compte MT5 invalide.' });
      return;
    }
    if (typeof label !== 'string' || label.trim().length < 2) {
      res.status(400).json({ error: 'Libellé du compte requis.' });
      return;
    }
    if (typeof login !== 'string' || login.trim().length < 3) {
      res.status(400).json({ error: 'Numéro de login MT5 invalide.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 3) {
      res.status(400).json({ error: 'Mot de passe MT5 requis.' });
      return;
    }
    if (typeof brokerServer !== 'string' || brokerServer.trim().length < 2) {
      res.status(400).json({ error: 'Nom du serveur broker MT5 requis.' });
      return;
    }

    const validityCfg = resolveBridgeValidityConfig({
      mode: bridge_token_validity_mode,
      days: bridge_token_validity_days,
      expiresAt: bridge_token_expires_at,
    });
    if (validityCfg.error) {
      res.status(400).json({ error: validityCfg.error });
      return;
    }

    const dailyEnabledInt = daily_profit_limit_enabled ? 1 : 0;
    const dailyMode: DailyProfitLimitMode = daily_profit_limit_mode === 'percent' ? 'percent' : 'amount';
    const rawDailyVal = Number(daily_profit_limit_value);
    const dailyValue = Number.isFinite(rawDailyVal)
      ? Math.max(0, dailyMode === 'percent' ? Math.min(1000, rawDailyVal) : Math.min(100_000_000, rawDailyVal))
      : 0;
    if (dailyEnabledInt && dailyValue <= 0) {
      res.status(400).json({ error: 'Le seuil de profit max journalier doit être strictement positif.' });
      return;
    }
    const dailyAction: DailyProfitLimitAction =
      daily_profit_limit_action === 'block_only' ? 'block_only' : 'close_and_block';

    const ddMode =
      daily_drawdown_mode !== undefined
        ? normalizeDailyDrawdownMode(daily_drawdown_mode, daily_drawdown_enabled, daily_drawdown_percent)
        : daily_drawdown_enabled && Number(daily_drawdown_percent) > 0
          ? 'manual'
          : 'inherit_global';
    const ddEnabledInt = ddMode === 'manual' ? 1 : 0;
    const rawDdPct = Number(daily_drawdown_percent);
    const ddPercent =
      ddMode === 'manual' && Number.isFinite(rawDdPct)
        ? Math.max(0, Math.min(100, Number(rawDdPct.toFixed(2))))
        : 0;
    if (ddMode === 'manual' && ddPercent <= 0) {
      res.status(400).json({
        error: 'Le seuil de drawdown journalier (%) doit être compris entre 0.1 et 100.',
      });
      return;
    }
    const ddAction: DailyProfitLimitAction =
      daily_drawdown_action === 'block_only' ? 'block_only' : 'close_and_block';

    const masterBeEnabledInt = role === 'master' && master_be_enabled ? 1 : 0;
    const masterBeTriggerMode: MasterBeTriggerMode = master_be_trigger_mode === 'percent' ? 'percent' : 'pips';
    const masterBeTriggerValue = Number.isFinite(Number(master_be_trigger_value))
      ? Math.max(0.1, Math.min(100_000, Number(master_be_trigger_value)))
      : 20;
    const masterBeOffsetPips = Number.isFinite(Number(master_be_offset_pips))
      ? Math.max(0, Math.min(10_000, Number(master_be_offset_pips)))
      : 2;

    const masterTrailingEnabledInt = role === 'master' && master_trailing_enabled ? 1 : 0;
    const masterTrailingMode: MasterTrailingMode = master_trailing_mode === 'pips' ? 'pips' : 'percent';
    const masterTrailingActMode: MasterBeTriggerMode =
      master_trailing_activation_mode === 'percent' ? 'percent' : 'pips';
    const masterTrailingActVal = Number.isFinite(Number(master_trailing_activation_value))
      ? Math.max(0.1, Math.min(100_000, Number(master_trailing_activation_value)))
      : 30;
    const rawTrailingVal = Number(master_trailing_value);
    const masterTrailingVal =
      masterTrailingMode === 'percent'
        ? Number.isFinite(rawTrailingVal)
          ? Math.min(95, Math.max(1, rawTrailingVal))
          : 50
        : Number.isFinite(rawTrailingVal)
          ? Math.max(0.5, Math.min(100_000, rawTrailingVal))
          : 15;

    // Enforce subscriber account quotas
    if (req.user!.role === 'master_trader') {
      const sub = syncAndGetUserSubscription(ownerId);
      const usage = getUserAccountUsage(ownerId);
      if (!sub) {
        res.status(403).json({ error: 'Abonnement introuvable.' });
        return;
      }
      if (role === 'master' && usage.master_count >= sub.max_master_accounts) {
        res.status(403).json({
          error: `Quota atteint : votre abonnement autorise ${sub.max_master_accounts} compte(s) Maître maximum.`,
        });
        return;
      }
      if (role === 'client' && usage.client_count >= sub.max_client_accounts) {
        res.status(403).json({
          error: `Quota atteint : votre abonnement autorise ${sub.max_client_accounts} sous-compte(s) Client maximum.`,
        });
        return;
      }
    }

    const rawToken = generateOpaqueToken(role === 'master' ? 'mt5m' : 'mt5c').token;
    const tokenHash = hashBridgeToken(rawToken);
    const tokenPrefix = `${rawToken.slice(0, 12)}••••`;
    const cleanRiskLevel = Math.min(5, Math.max(0.1, Number(investor_risk_level) || 1.0));
    const directSelectedInt = role === 'client' ? (direct_copy_selected ? 1 : 0) : 1;
    const telegramEnabledInt = telegram_enabled === false ? 0 : 1;
    const globalFallbackEnabledInt =
      role === 'client'
        ? global_fallback_enabled === false || global_fallback_enabled === 0
          ? 0
          : 1
        : 1;

    const info = db
      .prepare(
        `INSERT INTO mt5_accounts (
          owner_user_id, role, label, login, password_enc, server, currency,
          balance, equity, margin_free, leverage, open_positions, pending_orders,
          mt5_open, balance_synced, copy_enabled, direct_copy_selected, telegram_enabled, lot_mode, lot_value, max_lot, risk_basis,
          investor_risk_level, bridge_token_hash, bridge_token_prefix, bridge_token_enc,
          bridge_token_validity_mode, bridge_token_validity_days, bridge_token_expires_at,
          daily_profit_limit_enabled, daily_profit_limit_mode, daily_profit_limit_value, daily_profit_limit_action,
          daily_drawdown_mode, daily_drawdown_enabled, daily_drawdown_percent, daily_drawdown_action,
          master_be_enabled, master_be_trigger_mode, master_be_trigger_value, master_be_offset_pips,
          master_trailing_enabled, master_trailing_mode, master_trailing_activation_mode, master_trailing_activation_value, master_trailing_value,
          global_fallback_enabled, is_simulated, sync_uid, updated_at, last_heartbeat_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'USD', 0, 0, 0, 100, 0, 0, 0, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '')`
      )
      .run(
        ownerId,
        role,
        label.trim(),
        login.trim(),
        encryptCredential(password),
        brokerServer.trim(),
        directSelectedInt,
        telegramEnabledInt,
        lot_mode,
        Number(lot_value) || 1.0,
        Math.max(0.01, Number(max_lot) || 10.0),
        risk_basis === 'balance' ? 'balance' : 'equity',
        cleanRiskLevel,
        tokenHash,
        tokenPrefix,
        encryptBridgeToken(rawToken),
        validityCfg.mode,
        validityCfg.days,
        validityCfg.expiresAt,
        dailyEnabledInt,
        dailyMode,
        dailyValue,
        dailyAction,
        ddMode,
        ddEnabledInt,
        ddPercent,
        ddAction,
        masterBeEnabledInt,
        masterBeTriggerMode,
        masterBeTriggerValue,
        masterBeOffsetPips,
        masterTrailingEnabledInt,
        masterTrailingMode,
        masterTrailingActMode,
        masterTrailingActVal,
        masterTrailingVal,
        globalFallbackEnabledInt,
        crypto.randomUUID(),
        new Date().toISOString()
      );

    const accountId = Number(info.lastInsertRowid);
    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'BRIDGE',
      accountId,
      actor: req.user?.name,
      message: `Compte MT5 ${role === 'master' ? 'Maître' : 'Client'} ajouté : ${label.trim()} (${login.trim()}) — En attente du heartbeat EA MQL5`,
      details: `Mode lot: ${lot_mode} · Facteur risque: ${cleanRiskLevel}x · Validité jeton: ${validityCfg.expiresAt || 'Illimitée'}`,
    });

    const created = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(accountId) as Record<string, unknown>;
    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.status(201).json({ account: serializeAccount(created), bridgeToken: rawToken });
  }
);

app.patch(
  '/api/accounts/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }

    const {
      label,
      login,
      password,
      server: brokerServer,
      lot_mode,
      lot_value,
      max_lot,
      risk_basis,
      investor_risk_level,
      direct_copy_selected,
      telegram_enabled,
      bridge_token_validity_mode,
      bridge_token_validity_days,
      bridge_token_expires_at,
      daily_profit_limit_enabled,
      daily_profit_limit_mode,
      daily_profit_limit_value,
      daily_profit_limit_action,
      daily_drawdown_mode,
      daily_drawdown_enabled,
      daily_drawdown_percent,
      daily_drawdown_action,
      master_be_enabled,
      master_be_trigger_mode,
      master_be_trigger_value,
      master_be_offset_pips,
      master_trailing_enabled,
      master_trailing_mode,
      master_trailing_activation_mode,
      master_trailing_activation_value,
      master_trailing_value,
      global_fallback_enabled,
    } = req.body ?? {};

    const nextLabel = typeof label === 'string' && label.trim() ? label.trim() : String(existing.label);
    const nextLogin = typeof login === 'string' && login.trim() ? login.trim() : String(existing.login);
    const nextServer =
      typeof brokerServer === 'string' && brokerServer.trim() ? brokerServer.trim() : String(existing.server);
    const nextPasswordEnc =
      typeof password === 'string' && password.length >= 3
        ? encryptCredential(password)
        : String(existing.password_enc);
    const nextLotMode = (['fixed', 'multiplier', 'risk_percent', 'proportional'].includes(lot_mode)
      ? lot_mode
      : existing.lot_mode) as LotMode;
    const nextLotValue =
      lot_value !== undefined && Number.isFinite(Number(lot_value))
        ? Math.max(0.01, Number(lot_value))
        : Number(existing.lot_value);
    const nextMaxLot =
      max_lot !== undefined && Number.isFinite(Number(max_lot))
        ? Math.max(0.01, Number(max_lot))
        : Number(existing.max_lot);
    const nextRiskBasis = (risk_basis === 'equity' || risk_basis === 'balance'
      ? risk_basis
      : existing.risk_basis) as RiskBasis;
    const nextRiskLevel =
      investor_risk_level !== undefined && Number.isFinite(Number(investor_risk_level))
        ? Math.min(5, Math.max(0.1, Number(investor_risk_level)))
        : Number(existing.investor_risk_level ?? 1.0);
    const nextDirectSelected =
      direct_copy_selected !== undefined
        ? direct_copy_selected
          ? 1
          : 0
        : Number(existing.direct_copy_selected ?? 1);
    const nextTelegramEnabled =
      telegram_enabled !== undefined
        ? telegram_enabled
          ? 1
          : 0
        : Number(existing.telegram_enabled ?? 1);
    const nextGlobalFallbackEnabled =
      String(existing.role) === 'client'
        ? global_fallback_enabled !== undefined
          ? global_fallback_enabled === false || global_fallback_enabled === 0
            ? 0
            : 1
          : Number(existing.global_fallback_enabled ?? 1)
        : 1;

    const nextDailyEnabled =
      daily_profit_limit_enabled !== undefined
        ? daily_profit_limit_enabled
          ? 1
          : 0
        : Number(existing.daily_profit_limit_enabled ?? 0);
    const nextDailyMode: DailyProfitLimitMode =
      daily_profit_limit_mode === 'percent' || daily_profit_limit_mode === 'amount'
        ? daily_profit_limit_mode
        : String(existing.daily_profit_limit_mode || 'amount') === 'percent'
          ? 'percent'
          : 'amount';
    const rawNextDailyValue =
      daily_profit_limit_value !== undefined
        ? Number(daily_profit_limit_value)
        : Number(existing.daily_profit_limit_value ?? 0);
    const nextDailyValue = Number.isFinite(rawNextDailyValue)
      ? Math.max(
          0,
          nextDailyMode === 'percent' ? Math.min(1000, rawNextDailyValue) : Math.min(100_000_000, rawNextDailyValue)
        )
      : Number(existing.daily_profit_limit_value ?? 0);
    if (nextDailyEnabled && nextDailyValue <= 0) {
      res.status(400).json({ error: 'Le seuil de profit max journalier doit être strictement positif.' });
      return;
    }
    const nextDailyAction: DailyProfitLimitAction =
      daily_profit_limit_action === 'block_only' || daily_profit_limit_action === 'close_and_block'
        ? daily_profit_limit_action
        : String(existing.daily_profit_limit_action || 'close_and_block') === 'block_only'
          ? 'block_only'
          : 'close_and_block';

    const existingDdMode = normalizeDailyDrawdownMode(
      existing.daily_drawdown_mode,
      existing.daily_drawdown_enabled,
      existing.daily_drawdown_percent
    );
    const nextDdMode =
      daily_drawdown_mode !== undefined
        ? normalizeDailyDrawdownMode(daily_drawdown_mode, daily_drawdown_enabled, daily_drawdown_percent)
        : daily_drawdown_enabled !== undefined
          ? daily_drawdown_enabled
            ? 'manual'
            : 'inherit_global'
          : existingDdMode;
    const nextDdEnabled = nextDdMode === 'manual' ? 1 : 0;
    const rawNextDdPct =
      daily_drawdown_percent !== undefined
        ? Number(daily_drawdown_percent)
        : Number(existing.daily_drawdown_percent ?? 0);
    const nextDdPercent =
      nextDdMode === 'manual'
        ? Number.isFinite(rawNextDdPct)
          ? Math.max(0, Math.min(100, Number(rawNextDdPct.toFixed(2))))
          : Number(existing.daily_drawdown_percent ?? 0)
        : 0;
    if (nextDdMode === 'manual' && nextDdPercent <= 0) {
      res.status(400).json({
        error: 'Le seuil de drawdown journalier (%) doit être compris entre 0.1 et 100.',
      });
      return;
    }
    const nextDdAction: DailyProfitLimitAction =
      daily_drawdown_action === 'block_only' || daily_drawdown_action === 'close_and_block'
        ? daily_drawdown_action
        : String(existing.daily_drawdown_action || 'close_and_block') === 'block_only'
          ? 'block_only'
          : 'close_and_block';

    const isMasterAcc = String(existing.role) === 'master';
    const nextMasterBeEnabled =
      isMasterAcc && master_be_enabled !== undefined
        ? master_be_enabled
          ? 1
          : 0
        : Number(existing.master_be_enabled ?? 0);
    const nextMasterBeTriggerMode: MasterBeTriggerMode =
      master_be_trigger_mode === 'percent' || master_be_trigger_mode === 'pips'
        ? master_be_trigger_mode
        : String(existing.master_be_trigger_mode || 'pips') === 'percent'
          ? 'percent'
          : 'pips';
    const nextMasterBeTriggerValue =
      master_be_trigger_value !== undefined && Number.isFinite(Number(master_be_trigger_value))
        ? Math.max(0.1, Math.min(100_000, Number(master_be_trigger_value)))
        : Number(existing.master_be_trigger_value ?? 20);
    const nextMasterBeOffsetPips =
      master_be_offset_pips !== undefined && Number.isFinite(Number(master_be_offset_pips))
        ? Math.max(0, Math.min(10_000, Number(master_be_offset_pips)))
        : Number(existing.master_be_offset_pips ?? 2);

    const nextMasterTrailingEnabled =
      isMasterAcc && master_trailing_enabled !== undefined
        ? master_trailing_enabled
          ? 1
          : 0
        : Number(existing.master_trailing_enabled ?? 0);
    const nextMasterTrailingMode: MasterTrailingMode =
      master_trailing_mode === 'pips' || master_trailing_mode === 'percent'
        ? master_trailing_mode
        : String(existing.master_trailing_mode || 'percent') === 'pips'
          ? 'pips'
          : 'percent';
    const nextMasterTrailingActMode: MasterBeTriggerMode =
      master_trailing_activation_mode === 'percent' || master_trailing_activation_mode === 'pips'
        ? master_trailing_activation_mode
        : String(existing.master_trailing_activation_mode || 'pips') === 'percent'
          ? 'percent'
          : 'pips';
    const nextMasterTrailingActVal =
      master_trailing_activation_value !== undefined && Number.isFinite(Number(master_trailing_activation_value))
        ? Math.max(0.1, Math.min(100_000, Number(master_trailing_activation_value)))
        : Number(existing.master_trailing_activation_value ?? 30);
    const rawNextTrailingVal =
      master_trailing_value !== undefined
        ? Number(master_trailing_value)
        : Number(existing.master_trailing_value ?? 50);
    const nextMasterTrailingVal =
      nextMasterTrailingMode === 'percent'
        ? Number.isFinite(rawNextTrailingVal)
          ? Math.min(95, Math.max(1, rawNextTrailingVal))
          : 50
        : Number.isFinite(rawNextTrailingVal)
          ? Math.max(0.5, Math.min(100_000, rawNextTrailingVal))
          : 15;

    let nextValidityMode = String(existing.bridge_token_validity_mode || 'unlimited');
    let nextValidityDays =
      existing.bridge_token_validity_days !== null && existing.bridge_token_validity_days !== undefined
        ? Number(existing.bridge_token_validity_days)
        : null;
    let nextValidityExpiresAt = existing.bridge_token_expires_at
      ? String(existing.bridge_token_expires_at)
      : null;

    if (
      bridge_token_validity_mode !== undefined ||
      bridge_token_validity_days !== undefined ||
      bridge_token_expires_at !== undefined
    ) {
      const validityCfg = resolveBridgeValidityConfig({
        mode: bridge_token_validity_mode,
        days: bridge_token_validity_days,
        expiresAt: bridge_token_expires_at,
        fallbackMode: nextValidityMode,
        fallbackDays: nextValidityDays,
        fallbackExpiresAt: nextValidityExpiresAt,
      });
      if (validityCfg.error) {
        res.status(400).json({ error: validityCfg.error });
        return;
      }
      nextValidityMode = validityCfg.mode;
      nextValidityDays = validityCfg.days;
      nextValidityExpiresAt = validityCfg.expiresAt;
    }

    db.prepare(
      `UPDATE mt5_accounts
       SET label = ?, login = ?, password_enc = ?, server = ?,
           lot_mode = ?, lot_value = ?, max_lot = ?, risk_basis = ?,
           investor_risk_level = ?, direct_copy_selected = ?, telegram_enabled = ?,
           bridge_token_validity_mode = ?, bridge_token_validity_days = ?, bridge_token_expires_at = ?,
           daily_profit_limit_enabled = ?, daily_profit_limit_mode = ?, daily_profit_limit_value = ?, daily_profit_limit_action = ?,
           daily_drawdown_mode = ?, daily_drawdown_enabled = ?, daily_drawdown_percent = ?, daily_drawdown_action = ?,
           master_be_enabled = ?, master_be_trigger_mode = ?, master_be_trigger_value = ?, master_be_offset_pips = ?,
           master_trailing_enabled = ?, master_trailing_mode = ?, master_trailing_activation_mode = ?, master_trailing_activation_value = ?, master_trailing_value = ?,
           global_fallback_enabled = ?, updated_at = ?
       WHERE id = ? AND owner_user_id = ?`
    ).run(
      nextLabel,
      nextLogin,
      nextPasswordEnc,
      nextServer,
      nextLotMode,
      nextLotValue,
      nextMaxLot,
      nextRiskBasis,
      nextRiskLevel,
      nextDirectSelected,
      nextTelegramEnabled,
      nextValidityMode,
      nextValidityDays,
      nextValidityExpiresAt,
      nextDailyEnabled,
      nextDailyMode,
      nextDailyValue,
      nextDailyAction,
      nextDdMode,
      nextDdEnabled,
      nextDdPercent,
      nextDdAction,
      nextMasterBeEnabled,
      nextMasterBeTriggerMode,
      nextMasterBeTriggerValue,
      nextMasterBeOffsetPips,
      nextMasterTrailingEnabled,
      nextMasterTrailingMode,
      nextMasterTrailingActMode,
      nextMasterTrailingActVal,
      nextMasterTrailingVal,
      nextGlobalFallbackEnabled,
      new Date().toISOString(),
      id,
      ownerId
    );

    if (!nextDailyEnabled) {
      db.prepare(
        "UPDATE mt5_accounts SET daily_limit_locked_date = '', daily_lock_bypass_date = '' WHERE id = ? AND owner_user_id = ?"
      ).run(id, ownerId);
    } else {
      syncAccountDailyTrackingDate(id, Number(existing.balance || 0));
      const refreshedRow = db
        .prepare('SELECT * FROM mt5_accounts WHERE id = ?')
        .get(id) as Record<string, unknown>;
      const refreshedStats = getAccountDailyStats(refreshedRow);
      if (refreshedStats.targetAmount !== null && refreshedStats.dailyPnlToday < refreshedStats.targetAmount) {
        db.prepare(
          "UPDATE mt5_accounts SET daily_limit_locked_date = '' WHERE id = ? AND owner_user_id = ?"
        ).run(id, ownerId);
      }
      evaluateDailyProfitLimits(ownerId, id);
    }

    if (!nextDdEnabled) {
      const checkRow = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!checkRow || !resolveEffectiveDailyDrawdown(checkRow).enabled) {
        db.prepare(
          "UPDATE mt5_accounts SET daily_drawdown_locked_date = '', daily_drawdown_bypass_date = '' WHERE id = ? AND owner_user_id = ?"
        ).run(id, ownerId);
      }
    } else {
      syncAccountDailyTrackingDate(id, Number(existing.balance || 0));
      const refreshedRow = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(id) as Record<string, unknown>;
      const refreshedStats = getAccountDailyStats(refreshedRow);
      const maxLossAmt = refreshedStats.referenceBalance > 0 ? (refreshedStats.referenceBalance * nextDdPercent) / 100 : 0;
      if (maxLossAmt > 0 && refreshedStats.dailyPnlToday > -maxLossAmt) {
        db.prepare(
          "UPDATE mt5_accounts SET daily_drawdown_locked_date = '' WHERE id = ? AND owner_user_id = ?"
        ).run(id, ownerId);
      }
    }
    evaluateDailyDrawdownLimits(ownerId);

    const tokenNowValid = !nextValidityExpiresAt || parseSqlUtcMs(nextValidityExpiresAt) > Date.now();
    if (tokenNowValid) {
      db.prepare(
        "UPDATE terminal_errors SET resolved = 1, resolved_at = datetime('now') WHERE account_id = ? AND code = 'BRIDGE_TOKEN_EXPIRED' AND resolved = 0"
      ).run(id);
    }

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'LOT_CALC',
      accountId: id,
      actor: req.user?.name,
      message: `Configuration mise à jour pour ${nextLabel}`,
      details: `Mode: ${nextLotMode} (${nextLotValue}) · Facteur: ${nextRiskLevel}x · Profit Max Jour: ${nextDailyEnabled ? `${nextDailyValue} ${nextDailyMode === 'percent' ? '%' : String(existing.currency || 'USD')}` : 'Désactivé'} · Drawdown Jour: ${nextDdEnabled ? `-${nextDdPercent}% (${nextDdAction})` : 'Désactivé'}`,
    });

    if (isMasterAcc) {
      evaluateMasterBeAndTrailing(ownerId);
    } else if (nextGlobalFallbackEnabled === 1) {
      evaluateGlobalFallbackBeAndTrailing(ownerId);
    }

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    const updated = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ account: serializeAccount(updated) });
  }
);

app.post(
  '/api/accounts/:id/toggle-copy',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }
    const nextState = acc.copy_enabled ? 0 : 1;
    db.prepare('UPDATE mt5_accounts SET copy_enabled = ? WHERE id = ? AND owner_user_id = ?').run(
      nextState,
      id,
      ownerId
    );

    addLog({
      ownerUserId: ownerId,
      level: nextState ? 'SUCCESS' : 'WARN',
      category: 'COPY_ENGINE',
      accountId: id,
      actor: req.user?.name,
      message: `Copy trading ${nextState ? 'activé' : 'mis en pause'} sur ${String(acc.label)} (${String(acc.login)})`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ copy_enabled: Boolean(nextState) });
  }
);

app.post(
  '/api/accounts/:id/toggle-direct-copy',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const acc = db
      .prepare("SELECT * FROM mt5_accounts WHERE id = ? AND role = 'client' AND owner_user_id = ?")
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Sous-compte client MT5 introuvable.' });
      return;
    }

    const explicit = req.body?.selected;
    const nextState =
      explicit !== undefined ? (explicit ? 1 : 0) : acc.direct_copy_selected ? 0 : 1;

    db.prepare('UPDATE mt5_accounts SET direct_copy_selected = ? WHERE id = ? AND owner_user_id = ?').run(
      nextState,
      id,
      ownerId
    );

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'COPY_ENGINE',
      accountId: id,
      actor: req.user?.name,
      message: `Réplication directe MT5 Maître ${nextState ? 'activée' : 'désactivée'} pour ${String(acc.label)}`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ direct_copy_selected: Boolean(nextState) });
  }
);

app.post(
  '/api/accounts/:id/toggle-telegram',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }

    const explicit = req.body?.enabled;
    const current = acc.telegram_enabled !== undefined ? Boolean(acc.telegram_enabled) : true;
    const nextState = explicit !== undefined ? (explicit ? 1 : 0) : current ? 0 : 1;

    db.prepare('UPDATE mt5_accounts SET telegram_enabled = ? WHERE id = ? AND owner_user_id = ?').run(
      nextState,
      id,
      ownerId
    );

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'TELEGRAM',
      accountId: id,
      actor: req.user?.name,
      message: `Exécution signaux Telegram ${nextState ? 'activée' : 'désactivée'} pour ${String(acc.label)} (${acc.role === 'master' ? 'Maître' : 'Client'})`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ telegram_enabled: Boolean(nextState) });
  }
);

app.post(
  '/api/accounts/:id/unlock-daily-limit',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }

    const todayUtc = getTodayUtcDateString();
    syncAccountDailyTrackingDate(id, Number(acc.balance || 0));
    db.prepare(
      `UPDATE mt5_accounts
       SET daily_limit_locked_date = '',
           daily_lock_bypass_date = ?
       WHERE id = ? AND owner_user_id = ?`
    ).run(todayUtc, id, ownerId);

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'COPY_ENGINE',
      accountId: id,
      actor: req.user?.name || 'Trader Maître',
      message: `Protection Profit Max Journalier débloquée manuellement pour ${String(acc.label)} jusqu’à minuit UTC`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    const updated = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ ok: true, account: serializeAccount(updated) });
  }
);

app.post(
  '/api/accounts/:id/unlock-daily-drawdown',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }

    const todayUtc = getTodayUtcDateString();
    syncAccountDailyTrackingDate(id, Number(acc.balance || 0));
    db.prepare(
      `UPDATE mt5_accounts
       SET daily_drawdown_locked_date = '',
           daily_drawdown_bypass_date = ?
       WHERE id = ? AND owner_user_id = ?`
    ).run(todayUtc, id, ownerId);

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'COPY_ENGINE',
      accountId: id,
      actor: req.user?.name || 'Trader Maître',
      message: `Protection Drawdown Journalier débloquée manuellement pour ${String(acc.label)} jusqu’à minuit UTC`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    const updated = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ ok: true, account: serializeAccount(updated) });
  }
);

app.get(
  '/api/accounts/global-protection',
  requireAuth,
  requireActiveSubscription,
  (req: AuthedRequest, res) => {
    res.json({ globalProtection: getGlobalProtectionWithLiveStatus(req.user!.id) });
  }
);

app.put(
  '/api/accounts/global-protection',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader', 'operator'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const body = (req.body ?? {}) as Partial<GlobalProtectionSettings>;

    if (
      body.global_be_trigger_value !== undefined &&
      (!Number.isFinite(Number(body.global_be_trigger_value)) || Number(body.global_be_trigger_value) <= 0)
    ) {
      res.status(400).json({ error: 'Le seuil minimum du Break-Even global doit être strictement positif.' });
      return;
    }
    if (
      body.global_be_offset_pips !== undefined &&
      (!Number.isFinite(Number(body.global_be_offset_pips)) || Number(body.global_be_offset_pips) < 0)
    ) {
      res.status(400).json({ error: 'Le décalage Break-Even en pips ne peut pas être négatif.' });
      return;
    }
    if (
      body.global_trailing_activation_value !== undefined &&
      (!Number.isFinite(Number(body.global_trailing_activation_value)) ||
        Number(body.global_trailing_activation_value) <= 0)
    ) {
      res.status(400).json({
        error: 'Le seuil minimum d’activation du Trailing global doit être strictement positif.',
      });
      return;
    }
    if (
      body.global_trailing_value !== undefined &&
      (!Number.isFinite(Number(body.global_trailing_value)) || Number(body.global_trailing_value) <= 0)
    ) {
      res.status(400).json({ error: 'La valeur du Trailing suiveur global doit être strictement positive.' });
      return;
    }

    if (
      body.pending_expiry_unit !== undefined &&
      body.pending_expiry_unit !== 'minutes' &&
      body.pending_expiry_unit !== 'hours' &&
      body.pending_expiry_unit !== 'days'
    ) {
      res.status(400).json({ error: 'Unité d’expiration invalide (minutes, hours ou days).' });
      return;
    }
    const existingGlobal = getGlobalProtectionSettings(ownerId);
    const effectiveExpUnit =
      body.pending_expiry_unit ?? existingGlobal.pending_expiry_unit ?? 'hours';
    const maxExpVal =
      effectiveExpUnit === 'days' ? 365 : effectiveExpUnit === 'hours' ? 8760 : 525600;
    if (body.pending_expiry_value !== undefined) {
      const expVal = Number(body.pending_expiry_value);
      if (!Number.isFinite(expVal) || expVal < 1 || expVal > maxExpVal) {
        res.status(400).json({
          error: `La durée d’expiration des ordres en attente doit être comprise entre 1 et ${maxExpVal} (${effectiveExpUnit}).`,
        });
        return;
      }
    }

    if (body.global_daily_drawdown_percent !== undefined) {
      const ddPct = Number(body.global_daily_drawdown_percent);
      if (!Number.isFinite(ddPct) || ddPct < 0 || ddPct > 100) {
        res.status(400).json({
          error: 'Le drawdown journalier global (%) doit être compris entre 0 et 100.',
        });
        return;
      }
    }
    if (
      body.global_daily_drawdown_enabled &&
      Number(body.global_daily_drawdown_percent ?? existingGlobal.global_daily_drawdown_percent ?? 0) <= 0
    ) {
      res.status(400).json({
        error: 'Veuillez définir un pourcentage de drawdown journalier global strictement positif.',
      });
      return;
    }

    const saved = saveGlobalProtectionSettings(ownerId, body);
    const expUnitShort =
      saved.pending_expiry_unit === 'days'
        ? 'j'
        : saved.pending_expiry_unit === 'minutes'
          ? 'min'
          : 'h';
    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'COPY_ENGINE',
      actor: req.user?.name || 'Trader Maître',
      message: `Protection Globale de Secours mise à jour (BE: ${
        saved.global_be_enabled ? `${saved.global_be_trigger_value}${saved.global_be_trigger_mode === 'percent' ? '%' : 'p'} -> +${saved.global_be_offset_pips}p` : 'OFF'
      } · Trailing: ${
        saved.global_trailing_enabled ? `min ${saved.global_trailing_activation_value}${saved.global_trailing_activation_mode === 'percent' ? '%' : 'p'} / suivi ${saved.global_trailing_value}${saved.global_trailing_mode === 'percent' ? '%' : 'p'}` : 'OFF'
      } · Exp. attente: ${
        saved.pending_expiry_enabled ? `${saved.pending_expiry_value} ${expUnitShort} (tous comptes)` : 'OFF'
      } · DD Jour secours: ${
        saved.global_daily_drawdown_enabled ? `-${saved.global_daily_drawdown_percent}% (${saved.global_daily_drawdown_action})` : 'OFF'
      })`,
    });

    evaluateGlobalFallbackBeAndTrailing(ownerId);
    evaluateGlobalPendingOrderExpirations(ownerId);
    evaluateDailyDrawdownLimits(ownerId);
    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ ok: true, globalProtection: getGlobalProtectionWithLiveStatus(ownerId) });
  }
);

app.post(
  '/api/accounts/select-direct-copy',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const { account_ids } = req.body ?? {};
    const selectedSet = new Set(
      Array.isArray(account_ids) ? account_ids.map(Number).filter(Number.isFinite) : []
    );
    const clients = db
      .prepare("SELECT id FROM mt5_accounts WHERE role = 'client' AND owner_user_id = ?")
      .all(ownerId) as { id: number }[];

    const updateStmt = db.prepare(
      'UPDATE mt5_accounts SET direct_copy_selected = ? WHERE id = ? AND owner_user_id = ?'
    );
    const tx = db.transaction(() => {
      for (const c of clients) {
        updateStmt.run(selectedSet.has(c.id) ? 1 : 0, c.id, ownerId);
      }
    });
    tx();

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ ok: true, selectedIds: Array.from(selectedSet) });
  }
);

app.post(
  '/api/accounts/:id/rotate-token',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }

    const {
      bridge_token_validity_mode,
      bridge_token_validity_days,
      bridge_token_expires_at,
    } = req.body ?? {};

    const validityCfg = resolveBridgeValidityConfig({
      mode: bridge_token_validity_mode,
      days: bridge_token_validity_days,
      expiresAt: bridge_token_expires_at,
      fallbackMode: String(acc.bridge_token_validity_mode || 'unlimited'),
      fallbackDays:
        acc.bridge_token_validity_days !== null && acc.bridge_token_validity_days !== undefined
          ? Number(acc.bridge_token_validity_days)
          : null,
      fallbackExpiresAt: acc.bridge_token_expires_at ? String(acc.bridge_token_expires_at) : null,
    });
    if (validityCfg.error) {
      res.status(400).json({ error: validityCfg.error });
      return;
    }

    const rawToken = generateOpaqueToken(acc.role === 'master' ? 'mt5m' : 'mt5c').token;
    const tokenHash = hashBridgeToken(rawToken);
    const tokenPrefix = `${rawToken.slice(0, 12)}••••`;

    db.prepare(
      `UPDATE mt5_accounts
       SET bridge_token_hash = ?, bridge_token_prefix = ?, bridge_token_enc = ?,
           bridge_token_validity_mode = ?, bridge_token_validity_days = ?, bridge_token_expires_at = ?
       WHERE id = ? AND owner_user_id = ?`
    ).run(
      tokenHash,
      tokenPrefix,
      encryptBridgeToken(rawToken),
      validityCfg.mode,
      validityCfg.days,
      validityCfg.expiresAt,
      id,
      ownerId
    );

    const tokenNowValid = !validityCfg.expiresAt || parseSqlUtcMs(validityCfg.expiresAt) > Date.now();
    if (tokenNowValid) {
      db.prepare(
        "UPDATE terminal_errors SET resolved = 1, resolved_at = datetime('now') WHERE account_id = ? AND code = 'BRIDGE_TOKEN_EXPIRED' AND resolved = 0"
      ).run(id);
    }

    addLog({
      ownerUserId: ownerId,
      level: 'WARN',
      category: 'BRIDGE',
      accountId: id,
      actor: req.user?.name,
      message: `Jeton Bridge régénéré pour ${String(acc.label)}`,
      details: `Validité : ${validityCfg.expiresAt || 'Illimitée'}`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({
      bridgeToken: rawToken,
      bridge_token_prefix: tokenPrefix,
      bridge_token_validity_mode: validityCfg.mode,
      bridge_token_validity_days: validityCfg.days,
      bridge_token_expires_at: validityCfg.expiresAt,
    });
  }
);

app.delete(
  '/api/accounts/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(id, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }
    if (acc.sync_uid) {
      recordSyncTombstone('mt5_accounts', String(acc.sync_uid));
    }
    db.prepare('DELETE FROM mt5_accounts WHERE id = ? AND owner_user_id = ?').run(id, ownerId);
    addLog({
      ownerUserId: ownerId,
      level: 'WARN',
      category: 'BRIDGE',
      actor: req.user?.name,
      message: `Compte MT5 supprimé : ${String(acc.label)} (${String(acc.login)})`,
    });
    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

// ================= MT5 ACCOUNT TRADING JOURNAL =================
function buildAccountJournalData(accountRow: Record<string, unknown>): AccountJournalData {
  const account = serializeAccount(accountRow) as import('./src/types.ts').Mt5Account;
  const accountId = account.id;

  const rawTrades = db
    .prepare(
      `SELECT t.*, a.label as account_label, a.login as account_login, a.role as account_role
       FROM trade_executions t
       JOIN mt5_accounts a ON a.id = t.account_id
       WHERE t.account_id = ?
       ORDER BY t.id DESC
       LIMIT 200`
    )
    .all(accountId) as Record<string, unknown>[];

  const trades: TradeExecution[] = rawTrades.map((t) => ({
    ...(t as unknown as TradeExecution),
    tp_targets: parseTpTargetsJson(t.tp_targets_json, [t.tp1, t.tp2, t.tp3]),
    pending_action: (t.pending_action ? String(t.pending_action) : '') as TradeExecution['pending_action'],
    execution_verified: Boolean(t.execution_verified),
    last_error: t.last_error ? String(t.last_error) : '',
  }));

  const closedChrono = [...trades]
    .filter((t) => t.status === 'CLOSED')
    .sort((a, b) => {
      const ta = parseSqlUtcMs(a.closed_at || a.opened_at);
      const tb = parseSqlUtcMs(b.closed_at || b.opened_at);
      if (ta !== tb) return ta - tb;
      return a.id - b.id;
    });

  let cumulative = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let peak = 0;
  let maxDrawdown = 0;

  for (const t of closedChrono) {
    const net = Number(t.profit || 0) + Number(t.commission || 0) + Number(t.swap || 0);
    cumulative = Number((cumulative + net).toFixed(2));
    if (net > 0) {
      wins++;
      grossProfit += net;
    } else {
      losses++;
      grossLoss += Math.abs(net);
    }
    if (cumulative > peak) peak = cumulative;
    const dd = peak - cumulative;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }

  const baseBalance = Number((account.balance - cumulative).toFixed(2));
  const curve: AccountJournalCurvePoint[] = [];
  if (closedChrono.length > 0) {
    curve.push({
      index: 0,
      timestamp: closedChrono[0].opened_at,
      trade_id: null,
      symbol: 'Départ',
      trade_pnl: 0,
      cumulative_pnl: 0,
      equity_estimate: baseBalance,
    });
    let running = 0;
    closedChrono.forEach((t, idx) => {
      const net = Number(t.profit || 0) + Number(t.commission || 0) + Number(t.swap || 0);
      running = Number((running + net).toFixed(2));
      curve.push({
        index: idx + 1,
        timestamp: t.closed_at || t.opened_at,
        trade_id: t.id,
        symbol: t.symbol,
        trade_pnl: Number(net.toFixed(2)),
        cumulative_pnl: running,
        equity_estimate: Number((baseBalance + running).toFixed(2)),
      });
    });
  }

  const openTrades = trades.filter((t) => t.status === 'OPEN');
  const pendingTrades = trades.filter((t) => t.status === 'PENDING');
  const floatingPnl = Number(
    openTrades.reduce((sum, t) => sum + Number(t.profit || 0), 0).toFixed(2)
  );

  const stats: AccountJournalStats = {
    total_trades: trades.length,
    open_trades: openTrades.length,
    pending_trades: pendingTrades.length,
    closed_trades: closedChrono.length,
    winning_trades: wins,
    losing_trades: losses,
    winrate: closedChrono.length > 0 ? Number(((wins / closedChrono.length) * 100).toFixed(1)) : 0,
    net_realized_pnl: Number(cumulative.toFixed(2)),
    gross_profit: Number(grossProfit.toFixed(2)),
    gross_loss: Number(grossLoss.toFixed(2)),
    profit_factor:
      grossLoss > 0
        ? Number((grossProfit / grossLoss).toFixed(2))
        : grossProfit > 0
          ? 99.9
          : null,
    max_drawdown: Number(maxDrawdown.toFixed(2)),
    floating_pnl: floatingPnl,
  };

  const noteRows = db
    .prepare(
      `SELECT n.*, t.ticket as linked_ticket, t.symbol as linked_symbol
       FROM account_journal_notes n
       LEFT JOIN trade_executions t ON t.id = n.linked_trade_id
       WHERE n.account_id = ?
       ORDER BY n.id DESC
       LIMIT 100`
    )
    .all(accountId) as Record<string, unknown>[];

  const notes: AccountJournalNote[] = noteRows.map((r) => ({
    id: Number(r.id),
    account_id: Number(r.account_id),
    title: String(r.title || ''),
    mood_tag: String(r.mood_tag || 'Analyse'),
    note: String(r.note || ''),
    linked_trade_id: r.linked_trade_id ? Number(r.linked_trade_id) : null,
    linked_trade_label:
      r.linked_ticket && r.linked_symbol ? `${String(r.linked_ticket)} (${String(r.linked_symbol)})` : null,
    equity_at_note: r.equity_at_note !== null && r.equity_at_note !== undefined ? Number(r.equity_at_note) : null,
    created_at: String(r.created_at),
    updated_at: String(r.updated_at || r.created_at),
  }));

  return { account, stats, curve, trades, notes };
}

app.get(
  '/api/accounts/:id/journal',
  requireAuth,
  requireActiveSubscription,
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const accId = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(accId, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }
    res.json(buildAccountJournalData(acc));
  }
);

app.post(
  '/api/accounts/:id/journal/notes',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader', 'operator'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const accId = Number(req.params.id);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(accId, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }

    const { title = '', mood_tag = 'Analyse', note = '', linked_trade_id = null } = req.body ?? {};
    const cleanNote = String(note || '').trim();
    if (!cleanNote) {
      res.status(400).json({ error: 'Le contenu de la note est requis.' });
      return;
    }

    let validLinkedTradeId: number | null = null;
    if (linked_trade_id !== null && linked_trade_id !== '' && Number(linked_trade_id) > 0) {
      const tr = db
        .prepare('SELECT id FROM trade_executions WHERE id = ? AND account_id = ? LIMIT 1')
        .get(Number(linked_trade_id), accId) as { id: number } | undefined;
      if (tr) {
        validLinkedTradeId = tr.id;
      }
    }

    const cleanTitle = String(title || '').trim().slice(0, 120);
    const cleanTag = String(mood_tag || 'Analyse').trim().slice(0, 40) || 'Analyse';
    const eqSnapshot = acc.balance_synced ? Number(acc.equity) : null;

    db.prepare(
      `INSERT INTO account_journal_notes (
        owner_user_id, account_id, title, mood_tag, note, linked_trade_id, equity_at_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(ownerId, accId, cleanTitle, cleanTag, cleanNote.slice(0, 2000), validLinkedTradeId, eqSnapshot);

    res.status(201).json(buildAccountJournalData(acc));
  }
);

app.delete(
  '/api/accounts/:id/journal/notes/:noteId',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader', 'operator'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const accId = Number(req.params.id);
    const noteId = Number(req.params.noteId);
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(accId, ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }
    const existing = db
      .prepare('SELECT id FROM account_journal_notes WHERE id = ? AND account_id = ? AND owner_user_id = ?')
      .get(noteId, accId, ownerId);
    if (!existing) {
      res.status(404).json({ error: 'Note de journal introuvable.' });
      return;
    }
    db.prepare('DELETE FROM account_journal_notes WHERE id = ? AND account_id = ?').run(noteId, accId);
    res.json(buildAccountJournalData(acc));
  }
);

// ================= MAM AUTOMATIC REPLICATION ENGINE (TENANT-ISOLATED) =================
function dispatchSignalToTargets(
  signalId: number,
  targetIds: number[],
  actorName: string,
  origin: 'WEB' | 'MT5_MASTER_EA' = 'WEB'
) {
  const signal = db.prepare('SELECT * FROM signals WHERE id = ?').get(signalId) as Record<string, unknown> | undefined;
  if (!signal) throw new Error('Signal introuvable');

  const master = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(signal.master_account_id) as
    | Record<string, unknown>
    | undefined;
  if (!master) throw new Error('Compte Maître introuvable');

  const ownerId = Number(master.owner_user_id);
  const masterId = Number(master.id);
  const symbol = normalizeTradingSymbol(String(signal.symbol)) || String(signal.symbol).toUpperCase();
  const commandSymbol = resolveSymbolForOwnerTerminal(ownerId, symbol).brokerSymbol || symbol;
  const orderType = String(signal.order_type) as OrderType;
  const masterLot = Number(signal.lot);
  const entryPrice = Number(signal.entry_price);
  const sl = signal.sl !== null ? Number(signal.sl) : null;
  const tp1 = signal.tp1 !== null ? Number(signal.tp1) : null;
  const tp2 = signal.tp2 !== null ? Number(signal.tp2) : null;
  const tp3 = signal.tp3 !== null ? Number(signal.tp3) : null;
  const tpTargets = parseTpTargetsJson(signal.tp_targets_json, [tp1, tp2, tp3]);
  const rawTpMode = String(signal.tp_mode || 'split_lot');
  const tpMode: TpMode =
    rawTpMode === 'full_lot' || rawTpMode === 'partial_close' ? rawTpMode : 'split_lot';
  const comment = String(signal.comment || '');
  const livePrice = getLivePrice(symbol, orderType, ownerId);
  const tradeStatus = isPendingOrder(orderType) ? 'PENDING' : 'OPEN';
  const amComment = `AM#${signalId}`;

  const existingMasterTrade = db
    .prepare('SELECT id FROM trade_executions WHERE signal_id = ? AND account_id = ? LIMIT 1')
    .get(signalId, masterId);
  if (!existingMasterTrade && !(origin === 'WEB' && isAccountDailyTradingBlocked(master))) {
    const masterLegs = buildTpLegs({
      totalLot: masterLot,
      tpMode,
      tp1,
      tp2,
      tp3,
      tpTargets,
    });
    const hasMultiLegs = masterLegs.length > 1;
    const insertMasterTrade = db.prepare(
      `INSERT INTO trade_executions (
        signal_id, account_id, ticket, symbol, order_type, lot,
        entry_price, current_price, sl, tp1, tp2, tp3, tp_targets_json, tp_index, tp_label, profit, commission, status, execution_verified, comment
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    );
    const insertMasterCmd = db.prepare(
      `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
       VALUES (?, ?, 'OPEN', ?, 'QUEUED')`
    );

    const isMasterSim = Boolean(master.is_simulated);
    const masterVerified = origin === 'MT5_MASTER_EA' || isMasterSim ? 1 : 0;

    for (let i = 0; i < masterLegs.length; i++) {
      const leg = masterLegs[i];
      const masterTicket =
        !hasMultiLegs && signal.master_ticket
          ? String(signal.master_ticket)
          : `MT5-${Math.floor(910000 + Math.random() * 89999)}`;
      const legComment = hasMultiLegs ? `${amComment}#TP${leg.tpIndex}` : amComment;
      const legTargetsJson = JSON.stringify(leg.tpTargets ?? (leg.tp1 ? [leg.tp1] : []));

      const trInfo = insertMasterTrade.run(
        signalId,
        masterId,
        masterTicket,
        symbol,
        orderType,
        leg.lot,
        entryPrice,
        livePrice,
        sl,
        leg.tp1,
        leg.tp2,
        leg.tp3,
        legTargetsJson,
        leg.tpIndex,
        leg.tpLabel,
        Number((-leg.lot * 7).toFixed(2)),
        tradeStatus,
        masterVerified,
        comment
      );
      const tradeExecutionId = Number(trInfo.lastInsertRowid);

      if (origin === 'WEB' && !isMasterSim) {
        insertMasterCmd.run(
          masterId,
          signalId,
          JSON.stringify({
            signalId,
            tradeExecutionId,
            tpIndex: leg.tpIndex,
            tpMode,
            ticket: masterTicket,
            symbol: commandSymbol,
            orderType,
            lot: leg.lot,
            entryPrice,
            sl,
            tp1: leg.tp1,
            tp2: leg.tp2,
            tp3: leg.tp3,
            tpTargets: leg.tpTargets ?? [],
            comment: legComment,
          })
        );
      }
    }

    if (origin === 'WEB') {
      addLog({
        ownerUserId: ownerId,
        level: master.balance_synced && master.mt5_open ? 'SUCCESS' : 'WARN',
        category: 'BRIDGE',
        accountId: masterId,
        signalId,
        actor: actorName,
        message:
          master.balance_synced && master.mt5_open
            ? `Commande OPEN (${masterLegs.length} position(s)) envoyée au terminal Maître ${String(master.label)} (${orderType} ${masterLot.toFixed(2)} ${symbol})`
            : `Commande OPEN (${masterLegs.length} position(s)) mise en file pour Maître ${String(master.label)} (en attente de heartbeat EA)`,
      });
    }

    recalculateAccountCounts(masterId);
  }

  let executedCount = 0;
  let skippedClosedCount = 0;
  let skippedUnsyncedCount = 0;
  let skippedDisabledCount = 0;

  for (const clientId of targetIds) {
    // STRICT TENANT BOUNDARY: client must belong to the same owner_user_id as master
    const client = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND role = ? AND owner_user_id = ?')
      .get(clientId, 'client', ownerId) as Record<string, unknown> | undefined;
    if (!client) continue;

    const dup = db
      .prepare("SELECT id FROM trade_executions WHERE signal_id = ? AND account_id = ? AND status IN ('OPEN', 'PENDING') LIMIT 1")
      .get(signalId, clientId);
    if (dup) continue;

    if (isBridgeTokenExpired(client)) {
      skippedDisabledCount++;
      addTerminalError({
        ownerUserId: ownerId,
        accountId: clientId,
        signalId,
        code: 'BRIDGE_TOKEN_EXPIRED',
        severity: 'critical',
        message: `Réplication bloquée sur « ${String(client.label)} » : jeton Bridge EA expiré.`,
      });
      addLog({
        ownerUserId: ownerId,
        level: 'ERROR',
        category: 'BRIDGE',
        accountId: clientId,
        signalId,
        actor: actorName,
        message: `Signal #${signalId} ignoré sur ${String(client.label)} : jeton Bridge expiré`,
      });
      continue;
    }

    if (!client.copy_enabled) {
      skippedDisabledCount++;
      addLog({
        ownerUserId: ownerId,
        level: 'WARN',
        category: 'COPY_ENGINE',
        accountId: clientId,
        signalId,
        actor: actorName,
        message: `Signal #${signalId} (${symbol}) ignoré : copy trading en pause sur ${String(client.label)}`,
      });
      continue;
    }

    syncAccountDailyTrackingDate(clientId, Number(client.balance || 0));
    const freshClient =
      (db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(clientId) as Record<string, unknown> | undefined) ||
      client;
    if (isAccountDailyTradingBlocked(freshClient)) {
      skippedDisabledCount++;
      addLog({
        ownerUserId: ownerId,
        level: 'WARN',
        category: 'COPY_ENGINE',
        accountId: clientId,
        signalId,
        actor: actorName,
        message: `Signal #${signalId} (${symbol}) ignoré sur ${String(client.label)} : profit max journalier atteint jusqu’à minuit UTC`,
      });
      continue;
    }

    if (!client.balance_synced) {
      skippedUnsyncedCount++;
      addLog({
        ownerUserId: ownerId,
        level: 'WARN',
        category: 'BRIDGE',
        accountId: clientId,
        signalId,
        actor: actorName,
        message: `Signal #${signalId} ignoré sur ${String(client.label)} : capital non encore détecté via heartbeat EA MQL5`,
      });
      continue;
    }

    if (!client.mt5_open) {
      skippedClosedCount++;
      addTerminalError({
        ownerUserId: ownerId,
        accountId: clientId,
        signalId,
        code: 'ORDER_REJECTED_MT5_CLOSED',
        severity: 'critical',
        message: `Réplication impossible sur « ${String(client.label)} » : le terminal MT5 est fermé.`,
      });
      addLog({
        ownerUserId: ownerId,
        level: 'ERROR',
        category: 'COPY_ENGINE',
        accountId: clientId,
        signalId,
        actor: actorName,
        message: `Ordre rejeté sur ${String(client.label)} : terminal MT5 fermé`,
      });
      continue;
    }

    const calc = calculateClientLot({
      masterLot,
      masterBalance: Number(master.balance) || 10000,
      masterEquity: Number(master.equity) || 10000,
      clientBalance: Number(client.balance),
      clientEquity: Number(client.equity),
      lotMode: String(client.lot_mode) as LotMode,
      lotValue: Number(client.lot_value),
      maxLot: Number(client.max_lot),
      riskBasis: String(client.risk_basis) as RiskBasis,
      investorRiskLevel: Number(client.investor_risk_level ?? 1.0),
      symbol,
      entryPrice,
      slPrice: sl,
    });

    const clientLegs = buildTpLegs({
      totalLot: calc.lot,
      tpMode,
      tp1,
      tp2,
      tp3,
      tpTargets,
      maxLot: Number(client.max_lot),
    });
    const totalClientExposure = clientLegs.reduce((sum, leg) => sum + leg.lot, 0);

    if (Number(client.margin_free) < totalClientExposure * 120) {
      addTerminalError({
        ownerUserId: ownerId,
        accountId: clientId,
        signalId,
        code: 'ERR_NOT_ENOUGH_MONEY',
        severity: 'critical',
        message: `Marge libre insuffisante sur « ${String(client.label)} » pour exécuter ${totalClientExposure.toFixed(2)} lot(s) sur ${symbol}.`,
      });
      continue;
    }

    const hasClientMultiLegs = clientLegs.length > 1;
    const isClientSim = Boolean(client.is_simulated);
    const insertClientTrade = db.prepare(
      `INSERT INTO trade_executions (
        signal_id, account_id, ticket, symbol, order_type, lot,
        entry_price, current_price, sl, tp1, tp2, tp3, tp_targets_json, tp_index, tp_label, profit, commission, status, execution_verified, comment
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    );
    const insertClientCmd = db.prepare(
      `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
       VALUES (?, ?, 'OPEN', ?, 'QUEUED')`
    );

    for (const leg of clientLegs) {
      const ticket = `MT5-${Math.floor(920000 + Math.random() * 79999)}`;
      const legComment = hasClientMultiLegs ? `${amComment}#TP${leg.tpIndex}` : amComment;
      const legTargetsJson = JSON.stringify(leg.tpTargets ?? (leg.tp1 ? [leg.tp1] : []));
      const trInfo = insertClientTrade.run(
        signalId,
        clientId,
        ticket,
        symbol,
        orderType,
        leg.lot,
        entryPrice,
        livePrice,
        sl,
        leg.tp1,
        leg.tp2,
        leg.tp3,
        legTargetsJson,
        leg.tpIndex,
        leg.tpLabel,
        Number((-leg.lot * 7).toFixed(2)),
        tradeStatus,
        isClientSim ? 1 : 0,
        comment
      );
      const tradeExecutionId = Number(trInfo.lastInsertRowid);

      if (!isClientSim) {
        insertClientCmd.run(
          clientId,
          signalId,
          JSON.stringify({
            signalId,
            tradeExecutionId,
            tpIndex: leg.tpIndex,
            tpMode,
            ticket,
            symbol: commandSymbol,
            orderType,
            lot: leg.lot,
            entryPrice,
            sl,
            tp1: leg.tp1,
            tp2: leg.tp2,
            tp3: leg.tp3,
            tpTargets: leg.tpTargets ?? [],
            comment: legComment,
          })
        );
      }
    }

    recalculateAccountCounts(clientId);
    executedCount++;

    addLog({
      ownerUserId: ownerId,
      level: 'SUCCESS',
      category: 'COPY_ENGINE',
      accountId: clientId,
      signalId,
      actor: actorName,
      message: `Réplication auto sur ${String(client.label)} : ${orderType} ${totalClientExposure.toFixed(2)} ${symbol} (${clientLegs.length} ordre(s)) @ ${entryPrice}`,
      details: `${calc.formulaSummary} · Mode TP: ${tpMode}`,
    });
  }

  db.prepare("UPDATE signals SET status = 'ACTIVE', target_account_ids = ?, updated_at = datetime('now') WHERE id = ?").run(
    JSON.stringify(targetIds),
    signalId
  );

  recordEquitySnapshot(ownerId);
  return { executedCount, skippedClosedCount, skippedUnsyncedCount, skippedDisabledCount };
}

app.post(
  '/api/signals',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const {
      master_account_id,
      symbol,
      order_type,
      lot,
      entry_price,
      entry_mode = 'single',
      entry_min,
      entry_max,
      sl,
      tp1,
      tp2,
      tp3,
      tp_targets,
      tp_mode = 'split_lot',
      comment = '',
      target_account_ids,
    } = req.body ?? {};

    const resolvedTpMode: TpMode =
      tp_mode === 'full_lot' || tp_mode === 'partial_close' ? tp_mode : 'split_lot';

    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    if (!cleanSymbol) {
      res.status(400).json({ error: 'Symbole requis (ex. EURUSD, XAUUSD).' });
      return;
    }

    const validOrderTypes: OrderType[] = ['BUY', 'SELL', 'BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP'];
    if (!validOrderTypes.includes(order_type)) {
      res.status(400).json({ error: "Type d'ordre MT5 invalide." });
      return;
    }

    const numLot = Number(lot);
    if (!Number.isFinite(numLot) || numLot < 0.01) {
      res.status(400).json({ error: 'Lot maître minimum : 0.01.' });
      return;
    }

    const master = master_account_id
      ? (db
          .prepare("SELECT * FROM mt5_accounts WHERE id = ? AND role = 'master' AND owner_user_id = ?")
          .get(Number(master_account_id), ownerId) as Record<string, unknown> | undefined)
      : (db
          .prepare("SELECT * FROM mt5_accounts WHERE role = 'master' AND owner_user_id = ? ORDER BY id ASC LIMIT 1")
          .get(ownerId) as Record<string, unknown> | undefined);

    if (!master) {
      res.status(400).json({ error: 'Aucun compte Maître MT5 configuré dans votre espace.' });
      return;
    }

    syncAccountDailyTrackingDate(Number(master.id), Number(master.balance || 0));
    const freshMaster =
      (db
        .prepare('SELECT * FROM mt5_accounts WHERE id = ?')
        .get(Number(master.id)) as Record<string, unknown> | undefined) || master;
    if (isAccountDailyTradingBlocked(freshMaster)) {
      const reasonLabel = isAccountDailyDrawdownLocked(freshMaster)
        ? 'Drawdown journalier maximal'
        : 'Profit max journalier';
      res.status(400).json({
        error: `${reasonLabel} atteint sur « ${String(freshMaster.label)} » : nouveaux ordres bloqués jusqu’à minuit UTC (ou débloquez le compte).`,
      });
      return;
    }

    const numSl = sl !== null && sl !== '' && Number(sl) > 0 ? Number(sl) : null;
    const rawTpTargets = Array.isArray(tp_targets)
      ? tp_targets
          .slice(0, 12)
          .map((v: unknown) => (v !== null && v !== '' ? Number(v) : NaN))
          .filter((v: number) => Number.isFinite(v) && v > 0)
      : [tp1, tp2, tp3]
          .map((v) => (v !== null && v !== '' && v !== undefined ? Number(v) : NaN))
          .filter((v) => Number.isFinite(v) && v > 0);

    const ownedClientIds = new Set(
      (
        db
          .prepare("SELECT id FROM mt5_accounts WHERE role = 'client' AND owner_user_id = ?")
          .all(ownerId) as { id: number }[]
      ).map((r) => r.id)
    );

    const targets: number[] =
      Array.isArray(target_account_ids) && target_account_ids.length > 0
        ? target_account_ids.map(Number).filter((n) => Number.isFinite(n) && ownedClientIds.has(n))
        : (
            db
              .prepare("SELECT id FROM mt5_accounts WHERE role = 'client' AND copy_enabled = 1 AND owner_user_id = ?")
              .all(ownerId) as { id: number }[]
          ).map((r) => r.id);

    const insertSig = db.prepare(
      `INSERT INTO signals (
        owner_user_id, master_account_id, symbol, order_type, lot, entry_price, sl, tp1, tp2, tp3, tp_targets_json, tp_mode,
        comment, status, target_account_ids, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
    );

    if (entry_mode === 'zone') {
      const zMin = Number(entry_min);
      const zMax = Number(entry_max);
      const action: 'BUY' | 'SELL' = isBuyDirection(order_type) ? 'BUY' : 'SELL';
      const marketRef = getLivePrice(cleanSymbol, action, ownerId);
      const zoneResult = buildMasterZonePlannedOrders({
        symbol: cleanSymbol,
        action,
        entryMin: zMin,
        entryMax: zMax,
        marketRef,
        masterLot: numLot,
        tpMode: resolvedTpMode,
        tpTargets: rawTpTargets,
        sl: numSl,
      });

      if (zoneResult.error || zoneResult.orders.length === 0) {
        res.status(400).json({ error: zoneResult.error || "Paramètres de zone d'entrée invalides." });
        return;
      }

      const signalIds: number[] = [];
      let totalExecuted = 0;
      let totalClosedSkipped = 0;
      let totalUnsyncedSkipped = 0;
      let totalDisabledSkipped = 0;

      for (let i = 0; i < zoneResult.orders.length; i++) {
        const zo = zoneResult.orders[i];
        const baseComment = String(comment || 'MAM Zone').trim();
        const zoneSuffix =
          zoneResult.orders.length > 1
            ? ` · Zone ${zo.zoneLabel}${zo.tpLabel ? `→${zo.tpLabel}` : ''} (${i + 1}/${zoneResult.orders.length})`
            : zo.tpLabel
              ? ` · ${zo.tpLabel}`
              : '';
        const sigComment = `${baseComment}${zoneSuffix}`.slice(0, 120);

        const info = insertSig.run(
          ownerId,
          master.id,
          cleanSymbol,
          zo.orderType,
          zo.lot,
          zo.entryPrice,
          zo.sl,
          zo.tp1,
          zo.tp2,
          zo.tp3,
          JSON.stringify(zo.tpTargets),
          resolvedTpMode,
          sigComment,
          JSON.stringify(targets),
          ownerId
        );
        const sid = Number(info.lastInsertRowid);
        signalIds.push(sid);
        const dr = dispatchSignalToTargets(sid, targets, req.user?.name || 'Maître MAM', 'WEB');
        totalExecuted = Math.max(totalExecuted, dr.executedCount);
        totalClosedSkipped = Math.max(totalClosedSkipped, dr.skippedClosedCount);
        totalUnsyncedSkipped = Math.max(totalUnsyncedSkipped, dr.skippedUnsyncedCount);
        totalDisabledSkipped = Math.max(totalDisabledSkipped, dr.skippedDisabledCount);
      }

      broadcastSnapshot(ownerId);
      res.status(201).json({
        signalId: signalIds[0],
        signalIds,
        dispatchResult: {
          executedCount: totalExecuted,
          skippedClosedCount: totalClosedSkipped,
          skippedUnsyncedCount: totalUnsyncedSkipped,
          skippedDisabledCount: totalDisabledSkipped,
        },
      });
      return;
    }

    const resolvedEntry =
      entry_price && Number(entry_price) > 0
        ? Number(entry_price)
        : getLivePrice(cleanSymbol, order_type, ownerId);
    const numTp1 = rawTpTargets[0] ?? null;
    const numTp2 = rawTpTargets[1] ?? null;
    const numTp3 = rawTpTargets[2] ?? null;

    const validationErr = validateSignalPrices({
      orderType: order_type,
      entryPrice: resolvedEntry,
      sl: numSl,
      tp1: numTp1,
      tp2: numTp2,
      tp3: numTp3,
      tpTargets: rawTpTargets,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }

    const info = insertSig.run(
      ownerId,
      master.id,
      cleanSymbol,
      order_type,
      numLot,
      resolvedEntry,
      numSl,
      numTp1,
      numTp2,
      numTp3,
      JSON.stringify(rawTpTargets),
      resolvedTpMode,
      String(comment || '').slice(0, 120),
      JSON.stringify(targets),
      ownerId
    );

    const signalId = Number(info.lastInsertRowid);
    const dispatchResult = dispatchSignalToTargets(signalId, targets, req.user?.name || 'Maître MAM', 'WEB');

    broadcastSnapshot(ownerId);
    res.status(201).json({ signalId, signalIds: [signalId], dispatchResult });
  }
);

app.patch(
  '/api/signals/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const signalId = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM signals WHERE id = ? AND owner_user_id = ?')
      .get(signalId, ownerId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Signal introuvable.' });
      return;
    }
    if (existing.status === 'CANCELLED' || existing.status === 'CLOSED') {
      res.status(400).json({ error: 'Impossible de modifier un signal clôturé ou annulé.' });
      return;
    }

    const { entry_price, sl, tp1, tp2, tp3, tp_targets, lot, comment, target_account_ids } = req.body ?? {};
    const nextEntry =
      entry_price !== undefined && Number(entry_price) > 0 ? Number(entry_price) : Number(existing.entry_price);
    const nextLot = lot !== undefined && Number(lot) >= 0.01 ? Number(lot) : Number(existing.lot);
    const nextSl = sl === null || sl === '' ? null : sl !== undefined ? Number(sl) : (existing.sl as number | null);

    let nextTpTargets: number[];
    if (Array.isArray(tp_targets)) {
      nextTpTargets = tp_targets
        .slice(0, 12)
        .map((v: unknown) => (v !== null && v !== '' ? Number(v) : NaN))
        .filter((v: number) => Number.isFinite(v) && v > 0);
    } else if (tp1 !== undefined || tp2 !== undefined || tp3 !== undefined) {
      const existingList = parseTpTargetsJson(existing.tp_targets_json, [existing.tp1, existing.tp2, existing.tp3]);
      const t1 = tp1 === null || tp1 === '' ? null : tp1 !== undefined ? Number(tp1) : (existingList[0] ?? null);
      const t2 = tp2 === null || tp2 === '' ? null : tp2 !== undefined ? Number(tp2) : (existingList[1] ?? null);
      const t3 = tp3 === null || tp3 === '' ? null : tp3 !== undefined ? Number(tp3) : (existingList[2] ?? null);
      nextTpTargets = [t1, t2, t3, ...existingList.slice(3)].filter(
        (v): v is number => v !== null && Number.isFinite(v) && v > 0
      );
    } else {
      nextTpTargets = parseTpTargetsJson(existing.tp_targets_json, [existing.tp1, existing.tp2, existing.tp3]);
    }

    const nextTp1 = nextTpTargets[0] ?? null;
    const nextTp2 = nextTpTargets[1] ?? null;
    const nextTp3 = nextTpTargets[2] ?? null;
    const nextComment = comment !== undefined ? String(comment).slice(0, 120) : String(existing.comment);
    const nextTargets = Array.isArray(target_account_ids)
      ? JSON.stringify(target_account_ids.map(Number))
      : String(existing.target_account_ids);

    const validationErr = validateSignalPrices({
      orderType: existing.order_type as OrderType,
      entryPrice: nextEntry,
      sl: nextSl,
      tp1: nextTp1,
      tp2: nextTp2,
      tp3: nextTp3,
      tpTargets: nextTpTargets,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }

    db.prepare(
      `UPDATE signals
       SET lot = ?, entry_price = ?, sl = ?, tp1 = ?, tp2 = ?, tp3 = ?, tp_targets_json = ?, comment = ?,
           target_account_ids = ?, status = 'UPDATED', updated_at = datetime('now')
       WHERE id = ? AND owner_user_id = ?`
    ).run(
      nextLot,
      nextEntry,
      nextSl,
      nextTp1,
      nextTp2,
      nextTp3,
      JSON.stringify(nextTpTargets),
      nextComment,
      nextTargets,
      signalId,
      ownerId
    );

    const activeTrades = db
      .prepare(
        `SELECT t.*, a.is_simulated
         FROM trade_executions t
         JOIN mt5_accounts a ON a.id = t.account_id
         WHERE t.signal_id = ? AND t.status IN ('OPEN', 'PENDING')`
      )
      .all(signalId) as Record<string, unknown>[];

    const sigTpMode = String(existing.tp_mode || 'split_lot') as TpMode;
    const legCountByAccount = new Map<number, number>();
    for (const tr of activeTrades) {
      const aid = Number(tr.account_id);
      legCountByAccount.set(aid, (legCountByAccount.get(aid) || 0) + 1);
    }

    for (const tr of activeTrades) {
      const updatedEntry = tr.status === 'PENDING' ? nextEntry : Number(tr.entry_price);
      const tpIndex = Number(tr.tp_index || 1);
      const multiLeg = (legCountByAccount.get(Number(tr.account_id)) || 1) > 1;
      const legComment = multiLeg ? `AM#${signalId}#TP${tpIndex}` : `AM#${signalId}`;
      const isSim = Boolean(tr.is_simulated);

      if (sigTpMode === 'partial_close') {
        db.prepare(
          `UPDATE trade_executions
           SET entry_price = ?, sl = ?, tp1 = ?, tp2 = ?, tp3 = ?, tp_targets_json = ?, comment = ?, last_error = ''
           WHERE id = ?`
        ).run(updatedEntry, nextSl, nextTp1, nextTp2, nextTp3, JSON.stringify(nextTpTargets), nextComment, tr.id);

        if (!isSim) {
          db.prepare(
            `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
             VALUES (?, ?, 'MODIFY', ?, 'QUEUED')`
          ).run(
            tr.account_id,
            signalId,
            JSON.stringify({
              signalId,
              tradeExecutionId: Number(tr.id),
              tpIndex,
              tpMode: 'partial_close',
              ticket: tr.ticket,
              symbol: tr.symbol,
              orderType: tr.order_type,
              entryPrice: updatedEntry,
              sl: nextSl,
              tp1: nextTp1,
              tp2: nextTp2,
              tp3: nextTp3,
              tpTargets: nextTpTargets,
              comment: legComment,
            })
          );
        }
      } else {
        const legTp = nextTpTargets[tpIndex - 1] ?? null;
        db.prepare(
          `UPDATE trade_executions
           SET entry_price = ?, sl = ?, tp1 = ?, tp2 = NULL, tp3 = NULL, tp_targets_json = ?, comment = ?, last_error = ''
           WHERE id = ?`
        ).run(updatedEntry, nextSl, legTp, JSON.stringify(legTp ? [legTp] : []), nextComment, tr.id);

        if (!isSim) {
          db.prepare(
            `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
             VALUES (?, ?, 'MODIFY', ?, 'QUEUED')`
          ).run(
            tr.account_id,
            signalId,
            JSON.stringify({
              signalId,
              tradeExecutionId: Number(tr.id),
              tpIndex,
              tpMode: sigTpMode,
              ticket: tr.ticket,
              symbol: tr.symbol,
              orderType: tr.order_type,
              entryPrice: updatedEntry,
              sl: nextSl,
              tp1: legTp,
              tp2: null,
              tp3: null,
              tpTargets: legTp ? [legTp] : [],
              comment: legComment,
            })
          );
        }
      }
    }

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'SIGNAL',
      accountId: Number(existing.master_account_id),
      signalId,
      actor: req.user?.name,
      message: `Signal #${signalId} (${String(existing.symbol)}) mis à jour et propagé sur ${activeTrades.length} position(s)`,
    });

    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

function closeSignalExecutions(
  signalId: number,
  actorName: string,
  options?: { masterAlreadyClosed?: boolean; targetTpIndex?: number | null }
) {
  const existing = db.prepare('SELECT * FROM signals WHERE id = ?').get(signalId) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const ownerId = Number(existing.owner_user_id);
  const masterAccountId = Number(existing.master_account_id);
  const trades = (
    options?.targetTpIndex
      ? db
          .prepare(
            "SELECT * FROM trade_executions WHERE signal_id = ? AND tp_index = ? AND status IN ('OPEN', 'PENDING')"
          )
          .all(signalId, options.targetTpIndex)
      : db
          .prepare("SELECT * FROM trade_executions WHERE signal_id = ? AND status IN ('OPEN', 'PENDING')")
          .all(signalId)
  ) as Record<string, unknown>[];

  const legCountByAccount = new Map<number, number>();
  for (const tr of trades) {
    const aid = Number(tr.account_id);
    legCountByAccount.set(aid, (legCountByAccount.get(aid) || 0) + 1);
  }

  const affectedAccountIds = new Set<number>();
  let queuedConfirmCount = 0;

  for (const tr of trades) {
    const tradeId = Number(tr.id);
    const accId = Number(tr.account_id);
    const tpIndex = Number(tr.tp_index || 1);
    const multiLeg = (legCountByAccount.get(accId) || 1) > 1;
    const legComment = multiLeg ? `AM#${signalId}#TP${tpIndex}` : `AM#${signalId}`;
    affectedAccountIds.add(accId);

    const accInfo = db
      .prepare('SELECT is_simulated FROM mt5_accounts WHERE id = ?')
      .get(accId) as { is_simulated: number } | undefined;
    const isSim = Boolean(accInfo?.is_simulated);
    const isMasterClosedAlready = Boolean(options?.masterAlreadyClosed && accId === masterAccountId);

    // Check if an initial OPEN command is still QUEUED (not yet delivered to EA)
    const undeliveredOpen = !tr.execution_verified
      ? (db
          .prepare(
            `SELECT id FROM bridge_commands
             WHERE account_id = ? AND signal_id = ? AND action = 'OPEN' AND status = 'QUEUED'
               AND payload LIKE ? LIMIT 1`
          )
          .get(accId, signalId, `%"tradeExecutionId":${tradeId}%`) as { id: number } | undefined)
      : undefined;

    if (undeliveredOpen) {
      db.prepare("UPDATE bridge_commands SET status = 'FAILED' WHERE id = ?").run(undeliveredOpen.id);
      db.prepare(
        "UPDATE trade_executions SET status = 'CANCELLED', pending_action = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tradeId);
      continue;
    }

    if (isSim || isMasterClosedAlready) {
      db.prepare(
        "UPDATE trade_executions SET status = ?, pending_action = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tr.status === 'PENDING' ? 'CANCELLED' : 'CLOSED', tradeId);
      continue;
    }

    const desiredAction = tr.status === 'PENDING' ? 'CANCEL' : 'CLOSE';
    db.prepare(
      "UPDATE trade_executions SET pending_action = ?, last_error = '' WHERE id = ?"
    ).run(desiredAction, tradeId);

    const existingCloseCmd = db
      .prepare(
        `SELECT id FROM bridge_commands
         WHERE account_id = ? AND signal_id = ? AND action IN ('CLOSE', 'CANCEL')
           AND status IN ('QUEUED', 'DELIVERED') AND payload LIKE ? LIMIT 1`
      )
      .get(accId, signalId, `%"tradeExecutionId":${tradeId}%`);

    if (!existingCloseCmd) {
      db.prepare(
        `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
         VALUES (?, ?, ?, ?, 'QUEUED')`
      ).run(
        accId,
        signalId,
        desiredAction,
        JSON.stringify({
          signalId,
          tradeExecutionId: tradeId,
          tpIndex,
          ticket: tr.ticket,
          symbol: tr.symbol,
          orderType: tr.order_type,
          comment: legComment,
        })
      );
    }
    queuedConfirmCount++;
  }

  const remainingAll = db
    .prepare('SELECT status FROM trade_executions WHERE signal_id = ?')
    .all(signalId) as { status: string }[];
  const stillAlive = remainingAll.some((t) => t.status === 'OPEN' || t.status === 'PENDING');
  let finalSignalStatus: string = 'CLOSING';

  if (!stillAlive) {
    const hasClosed = remainingAll.some((t) => t.status === 'CLOSED');
    finalSignalStatus = hasClosed ? 'CLOSED' : 'CANCELLED';
    db.prepare("UPDATE signals SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      finalSignalStatus,
      signalId
    );
  } else {
    db.prepare("UPDATE signals SET updated_at = datetime('now') WHERE id = ?").run(signalId);
  }

  for (const accId of affectedAccountIds) {
    recalculateAccountCounts(accId);
  }
  recordEquitySnapshot(ownerId);

  addLog({
    ownerUserId: ownerId,
    level: 'WARN',
    category: 'SIGNAL',
    accountId: masterAccountId,
    signalId,
    actor: actorName,
    message:
      queuedConfirmCount > 0
        ? `Clôture/annulation du Signal #${signalId} (${String(existing.symbol)}) envoyée à ${queuedConfirmCount} terminal(aux) MT5 (attente confirmation EA)`
        : `Signal #${signalId} (${String(existing.symbol)}) ${finalSignalStatus === 'CLOSED' ? 'clôturé' : 'annulé'} sur ${trades.length} exécution(s)`,
  });

  return finalSignalStatus;
}

function evaluateTelegramPendingLastTpAutoClose(ownerIdFilter?: number): Set<number> {
  const affectedOwners = new Set<number>();
  const targets = findTelegramPendingLastTpGroupsToClose(ownerIdFilter, getRealMarketQuoteForSymbol);
  for (const grp of targets) {
    for (const sid of grp.signalIds) {
      closeSignalExecutions(sid, 'Protection TP Final');
    }
    addLog({
      ownerUserId: grp.ownerId,
      level: 'WARN',
      category: 'TELEGRAM',
      signalId: grp.signalIds[0] ?? null,
      actor: 'Protection TP Final',
      message: `Ordres limites annulés (${grp.channelLabel}) : ${grp.symbol} ${grp.direction} a déjà atteint le dernier TP (${grp.lastTp}) à ${grp.marketPrice} sans déclencher les ${grp.pendingTradeCount} ordre(s) limite(s) (${grp.signalIds.length} signal(ux))`,
    });
    affectedOwners.add(grp.ownerId);
  }
  return affectedOwners;
}

function closeAccountActiveTrades(accountId: number, actorName: string): { closedCount: number; queuedCount: number } {
  const acc = db
    .prepare('SELECT id, owner_user_id, label, is_simulated FROM mt5_accounts WHERE id = ?')
    .get(accountId) as { id: number; owner_user_id: number; label: string; is_simulated: number } | undefined;
  if (!acc) return { closedCount: 0, queuedCount: 0 };

  const ownerId = Number(acc.owner_user_id);
  const isSim = Boolean(acc.is_simulated);
  const activeTrades = db
    .prepare("SELECT * FROM trade_executions WHERE account_id = ? AND status IN ('OPEN', 'PENDING')")
    .all(accountId) as Record<string, unknown>[];

  if (activeTrades.length === 0) return { closedCount: 0, queuedCount: 0 };

  const touchedSignalIds = new Set<number>();
  let closedCount = 0;
  let queuedCount = 0;

  for (const tr of activeTrades) {
    const tradeId = Number(tr.id);
    const sigId = Number(tr.signal_id);
    const tpIndex = Number(tr.tp_index || 1);
    touchedSignalIds.add(sigId);

    const totalLegsForAcc = (
      db
        .prepare('SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ?')
        .get(sigId, accountId) as { c: number }
    ).c;
    const legComment = totalLegsForAcc > 1 ? `AM#${sigId}#TP${tpIndex}` : `AM#${sigId}`;

    const undeliveredOpen = !tr.execution_verified
      ? (db
          .prepare(
            `SELECT id FROM bridge_commands
             WHERE account_id = ? AND signal_id = ? AND action = 'OPEN' AND status = 'QUEUED'
               AND payload LIKE ? LIMIT 1`
          )
          .get(accountId, sigId, `%"tradeExecutionId":${tradeId}%`) as { id: number } | undefined)
      : undefined;

    if (undeliveredOpen) {
      db.prepare("UPDATE bridge_commands SET status = 'FAILED' WHERE id = ?").run(undeliveredOpen.id);
      db.prepare(
        "UPDATE trade_executions SET status = 'CANCELLED', pending_action = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tradeId);
      closedCount++;
      continue;
    }

    if (isSim) {
      db.prepare(
        "UPDATE trade_executions SET status = ?, pending_action = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tr.status === 'PENDING' ? 'CANCELLED' : 'CLOSED', tradeId);
      closedCount++;
      continue;
    }

    const desiredAction = tr.status === 'PENDING' ? 'CANCEL' : 'CLOSE';
    db.prepare("UPDATE trade_executions SET pending_action = ?, last_error = '' WHERE id = ?").run(
      desiredAction,
      tradeId
    );
    const existingCloseCmd = db
      .prepare(
        `SELECT id FROM bridge_commands
         WHERE account_id = ? AND signal_id = ? AND action IN ('CLOSE', 'CANCEL')
           AND status IN ('QUEUED', 'DELIVERED') AND payload LIKE ? LIMIT 1`
      )
      .get(accountId, sigId, `%"tradeExecutionId":${tradeId}%`);

    if (!existingCloseCmd) {
      db.prepare(
        `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
         VALUES (?, ?, ?, ?, 'QUEUED')`
      ).run(
        accountId,
        sigId,
        desiredAction,
        JSON.stringify({
          signalId: sigId,
          tradeExecutionId: tradeId,
          tpIndex,
          ticket: tr.ticket,
          symbol: tr.symbol,
          orderType: tr.order_type,
          comment: legComment,
        })
      );
    }
    queuedCount++;
  }

  if (touchedSignalIds.size > 0) {
    syncParentSignalsStatus(touchedSignalIds, ownerId);
  }
  recalculateAccountCounts(accountId);
  recordEquitySnapshot(ownerId);

  if (closedCount > 0 || queuedCount > 0) {
    addLog({
      ownerUserId: ownerId,
      level: 'WARN',
      category: 'COPY_ENGINE',
      accountId,
      actor: actorName,
      message:
        queuedCount > 0
          ? `Fermeture globale envoyée au terminal ${acc.label} (${queuedCount} position(s)/ordre(s) en cours)`
          : `${closedCount} position(s)/ordre(s) clôturé(s) sur ${acc.label}`,
    });
  }

  return { closedCount, queuedCount };
}

function evaluateGlobalPendingOrderExpirations(ownerIdFilter?: number): Set<number> {
  const affectedOwners = new Set<number>();
  let settingsSql =
    'SELECT owner_user_id, pending_expiry_value, pending_expiry_unit FROM user_protection_settings WHERE pending_expiry_enabled = 1';
  const settingsParams: unknown[] = [];
  if (ownerIdFilter !== undefined) {
    settingsSql += ' AND owner_user_id = ?';
    settingsParams.push(ownerIdFilter);
  }
  const settingsRows = db.prepare(settingsSql).all(...settingsParams) as {
    owner_user_id: number;
    pending_expiry_value: number;
    pending_expiry_unit: string;
  }[];
  if (settingsRows.length === 0) return affectedOwners;

  const nowMs = Date.now();
  for (const cfg of settingsRows) {
    const ownerId = Number(cfg.owner_user_id);
    const unit =
      cfg.pending_expiry_unit === 'minutes' || cfg.pending_expiry_unit === 'days'
        ? cfg.pending_expiry_unit
        : 'hours';
    const rawVal = Number(cfg.pending_expiry_value ?? 0);
    if (!Number.isFinite(rawVal) || rawVal < 1) continue;
    const unitMs = unit === 'days' ? 86_400_000 : unit === 'minutes' ? 60_000 : 3_600_000;
    const expiryMs = rawVal * unitMs;
    const unitLabel = unit === 'days' ? 'j' : unit === 'minutes' ? 'min' : 'h';

    const pendingTrades = db
      .prepare(
        `SELECT t.*, a.label AS account_label, a.is_simulated
         FROM trade_executions t
         JOIN mt5_accounts a ON a.id = t.account_id
         WHERE a.owner_user_id = ?
           AND t.status = 'PENDING'
           AND (t.pending_action IS NULL OR t.pending_action = '')`
      )
      .all(ownerId) as Record<string, unknown>[];

    if (pendingTrades.length === 0) continue;

    const touchedSignalIds = new Set<number>();
    const touchedAccountIds = new Set<number>();
    const expiredPerAccount = new Map<number, { label: string; cancelled: number; queued: number }>();

    for (const tr of pendingTrades) {
      const orderType = String(tr.order_type || '').toUpperCase();
      if (orderType === 'BUY' || orderType === 'SELL') continue;

      const openedMs = parseSqlUtcMs(String(tr.opened_at || ''));
      if (openedMs <= 0 || nowMs - openedMs < expiryMs) continue;

      const tradeId = Number(tr.id);
      const accountId = Number(tr.account_id);
      const sigId = Number(tr.signal_id);
      const tpIndex = Number(tr.tp_index || 1);
      const isSim = Boolean(tr.is_simulated);
      const accLabel = String(tr.account_label || `Compte #${accountId}`);

      const totalLegsForAcc = (
        db
          .prepare('SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ?')
          .get(sigId, accountId) as { c: number }
      ).c;
      const legComment = totalLegsForAcc > 1 ? `AM#${sigId}#TP${tpIndex}` : `AM#${sigId}`;

      const entry = expiredPerAccount.get(accountId) || { label: accLabel, cancelled: 0, queued: 0 };

      const undeliveredOpen = !tr.execution_verified
        ? (db
            .prepare(
              `SELECT id FROM bridge_commands
               WHERE account_id = ? AND signal_id = ? AND action = 'OPEN' AND status = 'QUEUED'
                 AND payload LIKE ? LIMIT 1`
            )
            .get(accountId, sigId, `%"tradeExecutionId":${tradeId}%`) as { id: number } | undefined)
        : undefined;

      if (undeliveredOpen) {
        db.prepare("UPDATE bridge_commands SET status = 'FAILED' WHERE id = ?").run(undeliveredOpen.id);
        db.prepare(
          "UPDATE trade_executions SET status = 'CANCELLED', pending_action = '', closed_at = datetime('now') WHERE id = ?"
        ).run(tradeId);
        entry.cancelled++;
      } else if (isSim) {
        db.prepare(
          "UPDATE trade_executions SET status = 'CANCELLED', pending_action = '', closed_at = datetime('now') WHERE id = ?"
        ).run(tradeId);
        entry.cancelled++;
      } else {
        db.prepare("UPDATE trade_executions SET pending_action = 'CANCEL', last_error = '' WHERE id = ?").run(
          tradeId
        );
        const existingCancelCmd = db
          .prepare(
            `SELECT id FROM bridge_commands
             WHERE account_id = ? AND signal_id = ? AND action IN ('CLOSE', 'CANCEL')
               AND status IN ('QUEUED', 'DELIVERED') AND payload LIKE ? LIMIT 1`
          )
          .get(accountId, sigId, `%"tradeExecutionId":${tradeId}%`);

        if (!existingCancelCmd) {
          db.prepare(
            `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
             VALUES (?, ?, 'CANCEL', ?, 'QUEUED')`
          ).run(
            accountId,
            sigId,
            JSON.stringify({
              signalId: sigId,
              tradeExecutionId: tradeId,
              tpIndex,
              ticket: tr.ticket,
              symbol: tr.symbol,
              orderType: tr.order_type,
              comment: legComment,
            })
          );
        }
        entry.queued++;
      }

      expiredPerAccount.set(accountId, entry);
      touchedSignalIds.add(sigId);
      touchedAccountIds.add(accountId);
      affectedOwners.add(ownerId);
    }

    if (touchedSignalIds.size > 0) {
      syncParentSignalsStatus(touchedSignalIds, ownerId);
      for (const accId of touchedAccountIds) {
        recalculateAccountCounts(accId);
      }
      recordEquitySnapshot(ownerId);
      for (const [accId, info] of expiredPerAccount.entries()) {
        const total = info.cancelled + info.queued;
        if (total <= 0) continue;
        addLog({
          ownerUserId: ownerId,
          level: 'WARN',
          category: 'COPY_ENGINE',
          accountId: accId,
          actor: 'Expiration Ordre En Attente',
          message: `${total} ordre(s) en attente expiré(s) (> ${rawVal} ${unitLabel}) sur ${info.label} (${info.queued > 0 ? `${info.queued} annulation(s) envoyée(s) à MT5` : `${info.cancelled} annulé(s)`})`,
        });
      }
    }
  }

  return affectedOwners;
}

function evaluateDailyProfitLimits(ownerIdFilter?: number, accountIdFilter?: number): Set<number> {
  const affectedOwners = new Set<number>();
  const todayUtc = getTodayUtcDateString();

  let sql = 'SELECT * FROM mt5_accounts WHERE daily_profit_limit_enabled = 1 AND daily_profit_limit_value > 0';
  const params: unknown[] = [];
  if (ownerIdFilter !== undefined) {
    sql += ' AND owner_user_id = ?';
    params.push(ownerIdFilter);
  }
  if (accountIdFilter !== undefined) {
    sql += ' AND id = ?';
    params.push(accountIdFilter);
  }

  const accounts = db.prepare(sql).all(...params) as Record<string, unknown>[];
  for (const acc of accounts) {
    const accId = Number(acc.id);
    const ownerId = Number(acc.owner_user_id);
    syncAccountDailyTrackingDate(accId, Number(acc.balance || 0));

    const freshAcc = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(accId) as
      | Record<string, unknown>
      | undefined;
    if (!freshAcc) continue;
    if (String(freshAcc.daily_lock_bypass_date || '') === todayUtc) continue;

    const stats = getAccountDailyStats(freshAcc, todayUtc);
    if (stats.targetAmount === null || stats.targetAmount <= 0) continue;
    if (stats.dailyPnlToday < stats.targetAmount) continue;

    const alreadyLockedToday = String(freshAcc.daily_limit_locked_date || '') === todayUtc;
    if (!alreadyLockedToday) {
      db.prepare('UPDATE mt5_accounts SET daily_limit_locked_date = ? WHERE id = ?').run(todayUtc, accId);
      const action: DailyProfitLimitAction =
        String(freshAcc.daily_profit_limit_action || 'close_and_block') === 'block_only'
          ? 'block_only'
          : 'close_and_block';

      if (action === 'close_and_block') {
        closeAccountActiveTrades(accId, 'Protection Profit Max Journalier');
      }

      addLog({
        ownerUserId: ownerId,
        level: 'WARN',
        category: 'COPY_ENGINE',
        accountId: accId,
        actor: 'Protection Profit Max Journalier',
        message: `Objectif profit max journalier atteint sur ${String(freshAcc.label)} (+${stats.dailyPnlToday.toFixed(2)} / +${stats.targetAmount.toFixed(2)} ${String(freshAcc.currency || 'USD')}) — ${
          action === 'close_and_block'
            ? 'positions fermées & nouveaux ordres bloqués jusqu’à minuit UTC'
            : 'nouveaux ordres bloqués jusqu’à minuit UTC'
        }`,
      });
      affectedOwners.add(ownerId);
    }
  }

  return affectedOwners;
}

function evaluateDailyDrawdownLimits(ownerIdFilter?: number, accountIdFilter?: number): Set<number> {
  const affectedOwners = new Set<number>();
  const todayUtc = getTodayUtcDateString();

  let sql = 'SELECT * FROM mt5_accounts';
  const where: string[] = [];
  const params: unknown[] = [];
  if (ownerIdFilter !== undefined) {
    where.push('owner_user_id = ?');
    params.push(ownerIdFilter);
  }
  if (accountIdFilter !== undefined) {
    where.push('id = ?');
    params.push(accountIdFilter);
  }
  if (where.length > 0) sql += ` WHERE ${where.join(' AND ')}`;

  const accounts = db.prepare(sql).all(...params) as Record<string, unknown>[];
  for (const acc of accounts) {
    const accId = Number(acc.id);
    const ownerId = Number(acc.owner_user_id);
    const rule = resolveEffectiveDailyDrawdown(acc);
    if (!rule.enabled || rule.percent <= 0) continue;

    syncAccountDailyTrackingDate(accId, Number(acc.balance || 0));
    const freshAcc = db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(accId) as
      | Record<string, unknown>
      | undefined;
    if (!freshAcc) continue;
    if (String(freshAcc.daily_drawdown_bypass_date || '') === todayUtc) continue;

    const stats = getAccountDailyStats(freshAcc, todayUtc);
    if (stats.referenceBalance <= 0) continue;
    const maxLossAmount = Number(((stats.referenceBalance * rule.percent) / 100).toFixed(2));
    if (maxLossAmount <= 0) continue;
    if (stats.dailyPnlToday > -maxLossAmount) continue;

    const alreadyLockedToday = String(freshAcc.daily_drawdown_locked_date || '') === todayUtc;
    if (!alreadyLockedToday) {
      db.prepare('UPDATE mt5_accounts SET daily_drawdown_locked_date = ? WHERE id = ?').run(todayUtc, accId);
      if (rule.action === 'close_and_block') {
        closeAccountActiveTrades(accId, 'Protection Drawdown Journalier');
      }
      const currentDdPct = Number(((-stats.dailyPnlToday / stats.referenceBalance) * 100).toFixed(2));
      const sourceLabel =
        rule.source === 'global_inherited'
          ? ' [Hérité globale]'
          : rule.source === 'global_fallback'
            ? ' [Secours global]'
            : '';
      addLog({
        ownerUserId: ownerId,
        level: 'WARN',
        category: 'COPY_ENGINE',
        accountId: accId,
        actor: 'Protection Drawdown Journalier',
        message: `Drawdown max journalier atteint${sourceLabel} sur ${String(freshAcc.label)} (-${currentDdPct.toFixed(2)}% / -${rule.percent.toFixed(2)}% · ${stats.dailyPnlToday.toFixed(2)} ${String(freshAcc.currency || 'USD')}) — ${
          rule.action === 'close_and_block'
            ? 'positions fermées & nouveaux ordres bloqués jusqu’à minuit UTC'
            : 'nouveaux ordres bloqués jusqu’à minuit UTC'
        }`,
      });
      affectedOwners.add(ownerId);
    }
  }

  return affectedOwners;
}

function evaluateMasterBeAndTrailing(ownerIdFilter?: number): Set<number> {
  const affectedOwners = new Set<number>();

  const sql =
    ownerIdFilter !== undefined
      ? "SELECT * FROM mt5_accounts WHERE role = 'master' AND owner_user_id = ? AND (master_be_enabled = 1 OR master_trailing_enabled = 1)"
      : "SELECT * FROM mt5_accounts WHERE role = 'master' AND (master_be_enabled = 1 OR master_trailing_enabled = 1)";
  const masters = (
    ownerIdFilter !== undefined ? db.prepare(sql).all(ownerIdFilter) : db.prepare(sql).all()
  ) as Record<string, unknown>[];

  for (const master of masters) {
    const masterId = Number(master.id);
    const ownerId = Number(master.owner_user_id);
    const isMasterSim = Boolean(master.is_simulated);
    const beEnabled = Boolean(master.master_be_enabled);
    const trailingEnabled = Boolean(master.master_trailing_enabled);
    if (!beEnabled && !trailingEnabled) continue;

    const beTriggerMode: MasterBeTriggerMode =
      String(master.master_be_trigger_mode || 'pips') === 'percent' ? 'percent' : 'pips';
    const beTriggerVal = Math.max(0.1, Number(master.master_be_trigger_value ?? 20));
    const beOffsetPips = Math.max(0, Number(master.master_be_offset_pips ?? 2));

    const trailingMode: MasterTrailingMode =
      String(master.master_trailing_mode || 'percent') === 'pips' ? 'pips' : 'percent';
    const trailingActMode: MasterBeTriggerMode =
      String(master.master_trailing_activation_mode || 'pips') === 'percent' ? 'percent' : 'pips';
    const trailingActVal = Math.max(0.1, Number(master.master_trailing_activation_value ?? 30));
    const trailingVal =
      trailingMode === 'percent'
        ? Math.min(95, Math.max(1, Number(master.master_trailing_value ?? 50)))
        : Math.max(0.5, Number(master.master_trailing_value ?? 15));

    const openTrades = db
      .prepare("SELECT * FROM trade_executions WHERE account_id = ? AND status = 'OPEN'")
      .all(masterId) as Record<string, unknown>[];

    if (openTrades.length === 0) continue;

    const masterBalance = Number(master.balance || 0);
    const ownerPrices = getEffectiveMarketPrices(ownerId);

    for (const tr of openTrades) {
      const tid = Number(tr.id);
      const sigId = Number(tr.signal_id);
      const symbol = String(tr.symbol || '').trim().toUpperCase();
      const orderType = String(tr.order_type) as OrderType;
      const spec = getSymbolSpec(symbol);
      const buy = isBuyDirection(orderType);
      const entry = Number(tr.entry_price);
      const lot = Number(tr.lot);
      if (!Number.isFinite(entry) || entry <= 0) continue;

      const realQuote = getRealMarketQuoteForSymbol(symbol, ownerId);
      const simQuote = isMasterSim ? ownerPrices[symbol] : undefined;
      const quote = realQuote || simQuote || null;
      const markPrice = quote
        ? buy
          ? quote.bid
          : quote.ask
        : Number(tr.current_price || 0);
      if (!Number.isFinite(markPrice) || markPrice <= 0) continue;

      const currentPips = (buy ? markPrice - entry : entry - markPrice) / spec.pipSize;
      const prevPeakPips = Number(tr.peak_profit_pips || 0);
      const prevPeakPrice =
        tr.peak_price !== null && tr.peak_price !== undefined ? Number(tr.peak_price) : null;

      let peakPips = prevPeakPips;
      let peakPrice = prevPeakPrice;
      if (currentPips > prevPeakPips && currentPips > 0) {
        peakPips = Number(currentPips.toFixed(2));
        peakPrice = markPrice;
      } else if (peakPrice === null && currentPips > 0) {
        peakPips = Number(currentPips.toFixed(2));
        peakPrice = markPrice;
      }

      if (peakPips !== prevPeakPips || peakPrice !== prevPeakPrice) {
        db.prepare('UPDATE trade_executions SET peak_price = ?, peak_profit_pips = ? WHERE id = ?').run(
          peakPrice,
          peakPips,
          tid
        );
      }

      const estPnl = computeFloatingPnL({
        symbol,
        orderType,
        lot,
        entryPrice: entry,
        currentPrice: markPrice,
      });
      const mt5Pnl = Number(tr.profit || 0) + Number(tr.swap || 0) + Number(tr.commission || 0);
      const currentProfitMoney = isMasterSim ? estPnl : mt5Pnl !== 0 ? mt5Pnl : estPnl;
      const currentProfitPct = masterBalance > 0 ? (currentProfitMoney / masterBalance) * 100 : 0;

      const roundPrice = (p: number) => Number(p.toFixed(spec.digits));
      const minStopBuffer = spec.pipSize * 0.5;
      const isStopSafeFromMark = (slPrice: number) =>
        buy ? slPrice < markPrice - minStopBuffer : slPrice > markPrice + minStopBuffer;

      let candidateSl: number | null = null;
      let nextBeApplied = Boolean(tr.be_applied);
      let nextTrailingActive = Boolean(tr.trailing_active);
      let triggerReason = '';

      // 1. Evaluate Break-Even (only moves SL once to entry + offset, or acts as floor)
      if (beEnabled) {
        const beThresholdMet =
          nextBeApplied ||
          (beTriggerMode === 'pips'
            ? peakPips >= beTriggerVal || currentPips >= beTriggerVal
            : masterBalance > 0 && currentProfitPct >= beTriggerVal);

        if (beThresholdMet && currentPips > beOffsetPips) {
          const beSl = roundPrice(buy ? entry + beOffsetPips * spec.pipSize : entry - beOffsetPips * spec.pipSize);
          if (isStopSafeFromMark(beSl)) {
            candidateSl = beSl;
            if (!nextBeApplied) {
              nextBeApplied = true;
              triggerReason = `Break-Even (+${beOffsetPips} pips)`;
            }
          }
        }
      }

      // 2. Evaluate Trailing Stop
      if (trailingEnabled) {
        const trailingThresholdMet =
          nextTrailingActive ||
          (trailingActMode === 'pips'
            ? peakPips >= trailingActVal || currentPips >= trailingActVal
            : masterBalance > 0 && currentProfitPct >= trailingActVal);

        if (trailingThresholdMet && peakPips > 0) {
          nextTrailingActive = true;
          const lockedPips =
            trailingMode === 'percent'
              ? peakPips * (1 - trailingVal / 100)
              : peakPips - trailingVal;

          if (lockedPips > -1e6) {
            const trailSl = roundPrice(
              buy ? entry + lockedPips * spec.pipSize : entry - lockedPips * spec.pipSize
            );
            if (isStopSafeFromMark(trailSl)) {
              if (candidateSl === null || (buy ? trailSl > candidateSl : trailSl < candidateSl)) {
                candidateSl = trailSl;
                triggerReason =
                  trailingMode === 'percent'
                    ? `Trailing ${trailingVal}% (pic +${peakPips.toFixed(1)}p → verrou +${lockedPips.toFixed(1)}p)`
                    : `Trailing ${trailingVal}p (pic +${peakPips.toFixed(1)}p → verrou +${lockedPips.toFixed(1)}p)`;
              }
            }
          }
        }
      }

      if (candidateSl === null) continue;

      const existingSl = tr.sl !== null && Number(tr.sl) > 0 ? Number(tr.sl) : null;
      const isBetterSl =
        existingSl === null ||
        (buy ? candidateSl >= existingSl + minStopBuffer : candidateSl <= existingSl - minStopBuffer);

      if (!isBetterSl) continue;

      // Avoid queuing duplicate MODIFY commands while one is still in flight for this Master trade
      const pendingModCmd = !isMasterSim
        ? db
            .prepare(
              `SELECT id FROM bridge_commands
               WHERE account_id = ? AND signal_id = ? AND action = 'MODIFY' AND status IN ('QUEUED', 'DELIVERED')
                 AND payload LIKE ? LIMIT 1`
            )
            .get(masterId, sigId, `%"tradeExecutionId":${tid}%`)
        : undefined;
      if (pendingModCmd) continue;

      const sigRow = db.prepare('SELECT * FROM signals WHERE id = ?').get(sigId) as Record<string, unknown> | undefined;
      if (!sigRow || (sigRow.status !== 'ACTIVE' && sigRow.status !== 'UPDATED')) continue;

      db.prepare(
        `UPDATE trade_executions
         SET sl = ?, be_applied = ?, trailing_active = ?, peak_price = ?, peak_profit_pips = ?
         WHERE id = ?`
      ).run(candidateSl, nextBeApplied ? 1 : 0, nextTrailingActive ? 1 : 0, peakPrice, peakPips, tid);

      if (!isMasterSim) {
        const totalForMaster = (
          db
            .prepare('SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ?')
            .get(sigId, masterId) as { c: number }
        ).c;
        const tpIdx = Number(tr.tp_index || 1);
        const legComment = totalForMaster > 1 ? `AM#${sigId}#TP${tpIdx}` : `AM#${sigId}`;
        const sigTpMode = String(sigRow.tp_mode || 'split_lot') as TpMode;
        const commandSymbol = resolveSymbolForOwnerTerminal(ownerId, symbol).brokerSymbol || symbol;

        db.prepare(
          `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
           VALUES (?, ?, 'MODIFY', ?, 'QUEUED')`
        ).run(
          masterId,
          sigId,
          JSON.stringify({
            signalId: sigId,
            tradeExecutionId: tid,
            tpIndex: tpIdx,
            tpMode: sigTpMode,
            ticket: tr.ticket,
            symbol: commandSymbol,
            orderType,
            entryPrice: entry,
            sl: candidateSl,
            tp1: tr.tp1 !== null ? Number(tr.tp1) : null,
            tp2: tr.tp2 !== null ? Number(tr.tp2) : null,
            tp3: tr.tp3 !== null ? Number(tr.tp3) : null,
            comment: legComment,
          })
        );
      }

      const freshMasterTrade = db.prepare('SELECT * FROM trade_executions WHERE id = ?').get(tid) as Record<string, unknown>;
      const sigTpModeForProp = String(sigRow.tp_mode || 'split_lot') as TpMode;
      const preservedNextTp =
        sigTpModeForProp === 'partial_close'
          ? sigRow.tp3 !== null && Number(sigRow.tp3) > 0
            ? Number(sigRow.tp3)
            : sigRow.tp2 !== null && Number(sigRow.tp2) > 0
              ? Number(sigRow.tp2)
              : sigRow.tp1 !== null
                ? Number(sigRow.tp1)
                : null
          : tr.tp1 !== null
            ? Number(tr.tp1)
            : null;
      propagateMasterModifyToClients({
        ownerId,
        masterAccountId: masterId,
        sig: sigRow,
        masterTrade: freshMasterTrade,
        nextEntry: entry,
        nextSl: candidateSl,
        nextTp: preservedNextTp,
        sourceLabel: triggerReason || 'Protection BE/Trailing Maître',
      });

      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'COPY_ENGINE',
        accountId: masterId,
        signalId: sigId,
        actor: 'Protection Maître',
        message: `${triggerReason || 'SL protégé'} sur ${symbol} (${String(tr.ticket)}) : SL déplacé à ${candidateSl.toFixed(spec.digits)} et propagé aux sous-comptes`,
      });

      affectedOwners.add(ownerId);
    }
  }

  return affectedOwners;
}

interface ClientFallbackCandidate {
  trade: Record<string, unknown>;
  reason: 'master_offline' | 'master_trade_closed';
}

function getClientTradesNeedingGlobalFallback(ownerUserId: number): ClientFallbackCandidate[] {
  const clientOpenTrades = db
    .prepare(
      `SELECT t.*, a.balance as account_balance, a.is_simulated as account_is_simulated,
              a.label as account_label, s.master_account_id as signal_master_account_id,
              s.tp_mode as signal_tp_mode,
              m.mt5_open as master_mt5_open
       FROM trade_executions t
       JOIN mt5_accounts a ON a.id = t.account_id
       JOIN signals s ON s.id = t.signal_id
       LEFT JOIN mt5_accounts m ON m.id = s.master_account_id
       WHERE a.owner_user_id = ?
         AND a.role = 'client'
         AND COALESCE(a.global_fallback_enabled, 1) = 1
         AND t.status = 'OPEN'
         AND (t.pending_action IS NULL OR t.pending_action = '')`
    )
    .all(ownerUserId) as Record<string, unknown>[];

  if (clientOpenTrades.length === 0) return [];

  const candidates: ClientFallbackCandidate[] = [];
  const masterLegsCountCache = new Map<string, number>();

  for (const tr of clientOpenTrades) {
    const sigId = Number(tr.signal_id);
    const masterAccId =
      tr.signal_master_account_id !== null && tr.signal_master_account_id !== undefined
        ? Number(tr.signal_master_account_id)
        : 0;
    const masterMt5Open = Boolean(tr.master_mt5_open);

    if (!masterAccId || !masterMt5Open) {
      candidates.push({ trade: tr, reason: 'master_offline' });
      continue;
    }

    const cacheKey = `${sigId}:${masterAccId}`;
    let totalMasterLegs = masterLegsCountCache.get(cacheKey);
    if (totalMasterLegs === undefined) {
      totalMasterLegs = (
        db
          .prepare('SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ?')
          .get(sigId, masterAccId) as { c: number }
      ).c;
      masterLegsCountCache.set(cacheKey, totalMasterLegs);
    }

    const tpIdx = Number(tr.tp_index || 1);
    const masterOpenForLeg =
      totalMasterLegs <= 1
        ? db
            .prepare(
              "SELECT id FROM trade_executions WHERE signal_id = ? AND account_id = ? AND status = 'OPEN' LIMIT 1"
            )
            .get(sigId, masterAccId)
        : db
            .prepare(
              "SELECT id FROM trade_executions WHERE signal_id = ? AND account_id = ? AND tp_index = ? AND status = 'OPEN' LIMIT 1"
            )
            .get(sigId, masterAccId, tpIdx);

    if (!masterOpenForLeg) {
      candidates.push({ trade: tr, reason: 'master_trade_closed' });
    }
  }

  return candidates;
}

function getGlobalProtectionWithLiveStatus(ownerUserId: number): GlobalProtectionSettings {
  const settings = getGlobalProtectionSettings(ownerUserId);
  const candidates = getClientTradesNeedingGlobalFallback(ownerUserId);
  const masterRows = db
    .prepare("SELECT mt5_open, balance_synced FROM mt5_accounts WHERE owner_user_id = ? AND role = 'master'")
    .all(ownerUserId) as Array<{ mt5_open: number; balance_synced: number }>;

  const anyMasterOnline = masterRows.some((m) => Boolean(m.mt5_open));
  const anyMasterSyncedOffline = masterRows.some((m) => Boolean(m.balance_synced) && !Boolean(m.mt5_open));

  let fallbackReason = 'Maître actif · En veille';
  if (candidates.length > 0) {
    const hasOffline = candidates.some((c) => c.reason === 'master_offline');
    fallbackReason = hasOffline
      ? `Relais actif (${candidates.length} pos. client · Maître fermé/hors ligne)`
      : `Relais actif (${candidates.length} pos. client · Position Maître clôturée)`;
  } else if (masterRows.length === 0) {
    fallbackReason = 'Aucun compte Maître · Prêt en secours';
  } else if (anyMasterSyncedOffline && !anyMasterOnline) {
    fallbackReason = 'Maître fermé/hors ligne (aucune position client éligible au secours)';
  }

  const globalDdEnabled = Boolean(settings.global_daily_drawdown_enabled) && Number(settings.global_daily_drawdown_percent ?? 0) > 0;
  const allOwnerRows = db
    .prepare('SELECT * FROM mt5_accounts WHERE owner_user_id = ?')
    .all(ownerUserId) as Record<string, unknown>[];
  const ddInheritedAccounts = globalDdEnabled
    ? allOwnerRows.filter((c) => {
        const src = resolveEffectiveDailyDrawdown(c).source;
        return src === 'global_inherited' || src === 'global_fallback';
      })
    : [];
  let ddFallbackReason = 'Désactivé';
  if (globalDdEnabled) {
    if (ddInheritedAccounts.length > 0) {
      ddFallbackReason = `Appliqué à ${ddInheritedAccounts.length} compte(s) en mode Hérité globale`;
    } else {
      ddFallbackReason = 'Prêt (tous les comptes sont en mode Manuel ou Désactivé)';
    }
  }

  return {
    ...settings,
    fallback_active:
      (settings.global_be_enabled || settings.global_trailing_enabled) && candidates.length > 0,
    fallback_reason: fallbackReason,
    fallback_client_trades_count: candidates.length,
    drawdown_fallback_active: globalDdEnabled && ddInheritedAccounts.length > 0,
    drawdown_fallback_reason: ddFallbackReason,
    drawdown_fallback_accounts_count: ddInheritedAccounts.length,
  };
}

function evaluateGlobalFallbackBeAndTrailing(ownerIdFilter?: number): Set<number> {
  const affectedOwners = new Set<number>();

  const ownerIds: number[] =
    ownerIdFilter !== undefined
      ? [ownerIdFilter]
      : (
          db
            .prepare(
              'SELECT owner_user_id FROM user_protection_settings WHERE global_be_enabled = 1 OR global_trailing_enabled = 1'
            )
            .all() as Array<{ owner_user_id: number }>
        ).map((r) => Number(r.owner_user_id));

  for (const ownerId of ownerIds) {
    const settings = getGlobalProtectionSettings(ownerId);
    if (!settings.global_be_enabled && !settings.global_trailing_enabled) continue;

    const candidates = getClientTradesNeedingGlobalFallback(ownerId);
    if (candidates.length === 0) continue;

    const ownerPrices = getEffectiveMarketPrices(ownerId);

    for (const { trade: tr, reason } of candidates) {
      const tid = Number(tr.id);
      const clientAccId = Number(tr.account_id);
      const sigId = Number(tr.signal_id);
      const isClientSim = Boolean(tr.account_is_simulated);
      const clientBalance = Number(tr.account_balance || 0);
      const symbol = String(tr.symbol || '').trim().toUpperCase();
      const orderType = String(tr.order_type) as OrderType;
      const spec = getSymbolSpec(symbol);
      const buy = isBuyDirection(orderType);
      const entry = Number(tr.entry_price);
      const lot = Number(tr.lot);
      if (!Number.isFinite(entry) || entry <= 0) continue;

      const realQuote = getRealMarketQuoteForSymbol(symbol, ownerId);
      const simQuote = isClientSim ? ownerPrices[symbol] : undefined;
      const quote = realQuote || simQuote || null;
      const markPrice = quote
        ? buy
          ? quote.bid
          : quote.ask
        : Number(tr.current_price || 0);
      if (!Number.isFinite(markPrice) || markPrice <= 0) continue;

      const currentPips = (buy ? markPrice - entry : entry - markPrice) / spec.pipSize;
      const prevPeakPips = Number(tr.peak_profit_pips || 0);
      const prevPeakPrice =
        tr.peak_price !== null && tr.peak_price !== undefined ? Number(tr.peak_price) : null;

      let peakPips = prevPeakPips;
      let peakPrice = prevPeakPrice;
      if (currentPips > prevPeakPips && currentPips > 0) {
        peakPips = Number(currentPips.toFixed(2));
        peakPrice = markPrice;
      } else if (peakPrice === null && currentPips > 0) {
        peakPips = Number(currentPips.toFixed(2));
        peakPrice = markPrice;
      }

      if (peakPips !== prevPeakPips || peakPrice !== prevPeakPrice) {
        db.prepare('UPDATE trade_executions SET peak_price = ?, peak_profit_pips = ? WHERE id = ?').run(
          peakPrice,
          peakPips,
          tid
        );
      }

      const estPnl = computeFloatingPnL({
        symbol,
        orderType,
        lot,
        entryPrice: entry,
        currentPrice: markPrice,
      });
      const mt5Pnl = Number(tr.profit || 0) + Number(tr.swap || 0) + Number(tr.commission || 0);
      const currentProfitMoney = isClientSim ? estPnl : mt5Pnl !== 0 ? mt5Pnl : estPnl;
      const currentProfitPct = clientBalance > 0 ? (currentProfitMoney / clientBalance) * 100 : 0;

      const roundPrice = (p: number) => Number(p.toFixed(spec.digits));
      const minStopBuffer = spec.pipSize * 0.5;
      const isStopSafeFromMark = (slPrice: number) =>
        buy ? slPrice < markPrice - minStopBuffer : slPrice > markPrice + minStopBuffer;

      let candidateSl: number | null = null;
      let nextBeApplied = Boolean(tr.be_applied);
      let nextTrailingActive = Boolean(tr.trailing_active);
      let triggerReason = '';

      if (settings.global_be_enabled) {
        const beThresholdMet =
          nextBeApplied ||
          (settings.global_be_trigger_mode === 'pips'
            ? peakPips >= settings.global_be_trigger_value || currentPips >= settings.global_be_trigger_value
            : clientBalance > 0 && currentProfitPct >= settings.global_be_trigger_value);

        if (beThresholdMet && currentPips > settings.global_be_offset_pips) {
          const beSl = roundPrice(
            buy
              ? entry + settings.global_be_offset_pips * spec.pipSize
              : entry - settings.global_be_offset_pips * spec.pipSize
          );
          if (isStopSafeFromMark(beSl)) {
            candidateSl = beSl;
            if (!nextBeApplied) {
              nextBeApplied = true;
              triggerReason = `BE Global Secours (+${settings.global_be_offset_pips} pips)`;
            }
          }
        }
      }

      if (settings.global_trailing_enabled) {
        const trailingThresholdMet =
          nextTrailingActive ||
          (settings.global_trailing_activation_mode === 'pips'
            ? peakPips >= settings.global_trailing_activation_value ||
              currentPips >= settings.global_trailing_activation_value
            : clientBalance > 0 && currentProfitPct >= settings.global_trailing_activation_value);

        if (trailingThresholdMet && peakPips > 0) {
          nextTrailingActive = true;
          const lockedPips =
            settings.global_trailing_mode === 'percent'
              ? peakPips * (1 - settings.global_trailing_value / 100)
              : peakPips - settings.global_trailing_value;

          if (lockedPips > -1e6) {
            const trailSl = roundPrice(
              buy ? entry + lockedPips * spec.pipSize : entry - lockedPips * spec.pipSize
            );
            if (isStopSafeFromMark(trailSl)) {
              if (candidateSl === null || (buy ? trailSl > candidateSl : trailSl < candidateSl)) {
                candidateSl = trailSl;
                triggerReason =
                  settings.global_trailing_mode === 'percent'
                    ? `Trailing Global Secours ${settings.global_trailing_value}% (pic +${peakPips.toFixed(1)}p → verrou +${lockedPips.toFixed(1)}p)`
                    : `Trailing Global Secours ${settings.global_trailing_value}p (pic +${peakPips.toFixed(1)}p → verrou +${lockedPips.toFixed(1)}p)`;
              }
            }
          }
        }
      }

      if (candidateSl === null) continue;

      const existingSl = tr.sl !== null && Number(tr.sl) > 0 ? Number(tr.sl) : null;
      const isBetterSl =
        existingSl === null ||
        (buy ? candidateSl >= existingSl + minStopBuffer : candidateSl <= existingSl - minStopBuffer);
      if (!isBetterSl) continue;

      const pendingModCmd = !isClientSim
        ? db
            .prepare(
              `SELECT id FROM bridge_commands
               WHERE account_id = ? AND signal_id = ? AND action = 'MODIFY' AND status IN ('QUEUED', 'DELIVERED')
                 AND payload LIKE ? LIMIT 1`
            )
            .get(clientAccId, sigId, `%"tradeExecutionId":${tid}%`)
        : undefined;
      if (pendingModCmd) continue;

      db.prepare(
        `UPDATE trade_executions
         SET sl = ?, be_applied = ?, trailing_active = ?, peak_price = ?, peak_profit_pips = ?
         WHERE id = ?`
      ).run(candidateSl, nextBeApplied ? 1 : 0, nextTrailingActive ? 1 : 0, peakPrice, peakPips, tid);

      if (!isClientSim) {
        const totalForClient = (
          db
            .prepare('SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ?')
            .get(sigId, clientAccId) as { c: number }
        ).c;
        const tpIdx = Number(tr.tp_index || 1);
        const legComment = totalForClient > 1 ? `AM#${sigId}#TP${tpIdx}` : `AM#${sigId}`;
        const sigTpMode = String(tr.signal_tp_mode || 'split_lot') as TpMode;
        const commandSymbol = resolveSymbolForOwnerTerminal(ownerId, symbol).brokerSymbol || symbol;

        db.prepare(
          `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
           VALUES (?, ?, 'MODIFY', ?, 'QUEUED')`
        ).run(
          clientAccId,
          sigId,
          JSON.stringify({
            signalId: sigId,
            tradeExecutionId: tid,
            tpIndex: tpIdx,
            tpMode: sigTpMode,
            ticket: tr.ticket,
            symbol: commandSymbol,
            orderType,
            entryPrice: entry,
            sl: candidateSl,
            tp1: tr.tp1 !== null ? Number(tr.tp1) : null,
            tp2: tr.tp2 !== null ? Number(tr.tp2) : null,
            tp3: tr.tp3 !== null ? Number(tr.tp3) : null,
            comment: legComment,
          })
        );
      }

      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'COPY_ENGINE',
        accountId: clientAccId,
        signalId: sigId,
        actor: 'Protection Globale Secours',
        message: `${triggerReason || 'SL protégé'} sur ${String(tr.account_label)} · ${symbol} (${String(tr.ticket)}) : SL déplacé à ${candidateSl.toFixed(spec.digits)} (${reason === 'master_offline' ? 'Maître hors ligne' : 'Position Maître clôturée'})`,
      });

      affectedOwners.add(ownerId);
    }
  }

  return affectedOwners;
}

app.post(
  '/api/signals/:id/cancel',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const signalId = Number(req.params.id);
    const sig = db.prepare('SELECT id FROM signals WHERE id = ? AND owner_user_id = ?').get(signalId, ownerId);
    if (!sig) {
      res.status(404).json({ error: 'Signal introuvable.' });
      return;
    }
    const status = closeSignalExecutions(signalId, req.user?.name || 'Trader Maître');
    broadcastSnapshot(ownerId);
    res.json({ ok: true, status });
  }
);

app.post(
  '/api/signals/:id/retry',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const signalId = Number(req.params.id);
    const sig = db
      .prepare('SELECT * FROM signals WHERE id = ? AND owner_user_id = ?')
      .get(signalId, ownerId) as Record<string, unknown> | undefined;
    if (!sig) {
      res.status(404).json({ error: 'Ordre maître introuvable.' });
      return;
    }
    if (sig.status === 'CLOSED' || sig.status === 'CANCELLED') {
      res.status(400).json({ error: 'Impossible de relancer un ordre déjà clôturé ou annulé.' });
      return;
    }

    const orderType = String(sig.order_type) as OrderType;
    const desiredStatus = isPendingOrder(orderType) ? 'PENDING' : 'OPEN';
    const tpMode = String(sig.tp_mode || 'split_lot');
    const trades = db
      .prepare('SELECT * FROM trade_executions WHERE signal_id = ?')
      .all(signalId) as Record<string, unknown>[];

    const legsPerAccount = new Map<number, number>();
    for (const tr of trades) {
      const aid = Number(tr.account_id);
      legsPerAccount.set(aid, (legsPerAccount.get(aid) || 0) + 1);
    }

    let retriedCount = 0;
    let skippedCount = 0;

    for (const tr of trades) {
      const pendingAct = String(tr.pending_action || '');
      const isClosingRetry =
        (tr.status === 'OPEN' || tr.status === 'PENDING') &&
        (pendingAct === 'CLOSE' || pendingAct === 'CANCEL');
      const needsOpenRetry = tr.status === 'REJECTED' || !tr.execution_verified;
      if (!isClosingRetry && !needsOpenRetry) continue;

      const accId = Number(tr.account_id);
      const acc = db
        .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
        .get(accId, ownerId) as Record<string, unknown> | undefined;
      if (!acc || isBridgeTokenExpired(acc) || !acc.mt5_open || !acc.balance_synced) {
        skippedCount++;
        continue;
      }
      if (acc.role === 'client' && !acc.copy_enabled && !isClosingRetry) {
        skippedCount++;
        continue;
      }

      const tradeId = Number(tr.id);
      const tpIndex = Number(tr.tp_index || 1);
      const multiLeg = (legsPerAccount.get(accId) || 1) > 1;
      const legComment = multiLeg ? `AM#${signalId}#TP${tpIndex}` : `AM#${signalId}`;

      if (isClosingRetry) {
        const closeAct = pendingAct === 'CANCEL' ? 'CANCEL' : 'CLOSE';
        db.prepare("UPDATE trade_executions SET last_error = '' WHERE id = ?").run(tradeId);
        db.prepare(
          `UPDATE bridge_commands
           SET status = 'FAILED'
           WHERE account_id = ? AND signal_id = ? AND action IN ('CLOSE', 'CANCEL') AND status IN ('QUEUED', 'DELIVERED')
             AND payload LIKE ?`
        ).run(accId, signalId, `%"tradeExecutionId":${tradeId}%`);
        db.prepare(
          `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
           VALUES (?, ?, ?, ?, 'QUEUED')`
        ).run(
          accId,
          signalId,
          closeAct,
          JSON.stringify({
            signalId,
            tradeExecutionId: tradeId,
            tpIndex,
            ticket: tr.ticket,
            symbol: tr.symbol,
            orderType: tr.order_type,
            comment: legComment,
          })
        );
        retriedCount++;
        continue;
      }

      db.prepare(
        `UPDATE trade_executions
         SET status = ?, pending_action = '', execution_verified = 0, last_error = '', closed_at = NULL
         WHERE id = ?`
      ).run(desiredStatus, tradeId);

      // Avoid duplicate queued commands for the exact same tradeExecutionId
      db.prepare(
        `UPDATE bridge_commands
         SET status = 'FAILED'
         WHERE account_id = ? AND signal_id = ? AND action = 'OPEN' AND status IN ('QUEUED', 'DELIVERED')
           AND payload LIKE ?`
      ).run(accId, signalId, `%"tradeExecutionId":${tradeId}%`);

      db.prepare(
        `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
         VALUES (?, ?, 'OPEN', ?, 'QUEUED')`
      ).run(
        accId,
        signalId,
        JSON.stringify({
          signalId,
          tradeExecutionId: tradeId,
          tpIndex,
          tpMode,
          ticket: tr.ticket,
          symbol: tr.symbol,
          orderType: tr.order_type,
          lot: Number(tr.lot),
          entryPrice: Number(tr.entry_price),
          sl: tr.sl !== null ? Number(tr.sl) : null,
          tp1: tr.tp1 !== null ? Number(tr.tp1) : null,
          tp2: tr.tp2 !== null ? Number(tr.tp2) : null,
          tp3: tr.tp3 !== null ? Number(tr.tp3) : null,
          comment: legComment,
        })
      );

      recalculateAccountCounts(accId);
      retriedCount++;
    }

    addLog({
      ownerUserId: ownerId,
      level: retriedCount > 0 ? 'INFO' : 'WARN',
      category: 'COPY_ENGINE',
      accountId: Number(sig.master_account_id),
      signalId,
      actor: req.user?.name || 'Trader Maître',
      message: `Relance d’exécution sur Signal #${signalId} (${String(sig.symbol)}) : ${retriedCount} ordre(s) remis en file, ${skippedCount} ignoré(s)`,
    });

    broadcastSnapshot(ownerId);
    res.json({ ok: true, retriedCount, skippedCount });
  }
);

app.post(
  '/api/signals/:id/approve',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const signalId = Number(req.params.id);
    const sig = db
      .prepare('SELECT * FROM signals WHERE id = ? AND owner_user_id = ?')
      .get(signalId, ownerId) as Record<string, unknown> | undefined;
    if (!sig) {
      res.status(404).json({ error: 'Ordre maître introuvable.' });
      return;
    }
    if (sig.status !== 'PENDING_VALIDATION') {
      res.status(400).json({ error: 'Cet ordre a déjà été validé ou clôturé.' });
      return;
    }

    const masterAcc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(Number(sig.master_account_id), ownerId) as Record<string, unknown> | undefined;
    if (masterAcc) {
      syncAccountDailyTrackingDate(Number(masterAcc.id), Number(masterAcc.balance || 0));
      const freshMasterAcc =
        (db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(Number(masterAcc.id)) as
          | Record<string, unknown>
          | undefined) || masterAcc;
      if (isAccountDailyTradingBlocked(freshMasterAcc)) {
        const reasonLabel = isAccountDailyDrawdownLocked(freshMasterAcc)
          ? 'Drawdown journalier maximal'
          : 'Profit max journalier';
        res.status(400).json({
          error: `${reasonLabel} atteint sur « ${String(freshMasterAcc.label)} » : validation bloquée jusqu’à minuit UTC (ou débloquez le compte).`,
        });
        return;
      }
    }

    const isTelegramSignal = Boolean(sig.telegram_message_id);
    if (isTelegramSignal && masterAcc && !masterAcc.telegram_enabled) {
      res.status(400).json({
        error: 'L’utilisation de Telegram est désactivée sur votre compte Maître MT5 (Menu Comptes MT5).',
      });
      return;
    }

    const ownedClientIds = new Set(
      (
        db
          .prepare(
            isTelegramSignal
              ? "SELECT id FROM mt5_accounts WHERE role = 'client' AND telegram_enabled = 1 AND owner_user_id = ?"
              : "SELECT id FROM mt5_accounts WHERE role = 'client' AND owner_user_id = ?"
          )
          .all(ownerId) as { id: number }[]
      ).map((r) => r.id)
    );
    let targets: number[] = [];
    try {
      const parsed = JSON.parse(String(sig.target_account_ids || '[]'));
      if (Array.isArray(parsed)) {
        targets = parsed.map(Number).filter((n) => Number.isFinite(n) && ownedClientIds.has(n));
      }
    } catch {
      targets = [];
    }
    if (targets.length === 0) {
      targets = (
        db
          .prepare(
            isTelegramSignal
              ? "SELECT id FROM mt5_accounts WHERE role = 'client' AND copy_enabled = 1 AND telegram_enabled = 1 AND owner_user_id = ?"
              : "SELECT id FROM mt5_accounts WHERE role = 'client' AND copy_enabled = 1 AND owner_user_id = ?"
          )
          .all(ownerId) as { id: number }[]
      ).map((r) => r.id);
    }

    db.prepare(
      "UPDATE signals SET status = 'ACTIVE', target_account_ids = ?, updated_at = datetime('now') WHERE id = ? AND owner_user_id = ?"
    ).run(JSON.stringify(targets), signalId, ownerId);

    const dispatchResult = dispatchSignalToTargets(
      signalId,
      targets,
      req.user?.name || 'Validation Maître',
      'WEB'
    );

    const tgMsgId = sig.telegram_message_id ? Number(sig.telegram_message_id) : null;
    if (tgMsgId) {
      const stillPending = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM signals WHERE telegram_message_id = ? AND owner_user_id = ? AND status = 'PENDING_VALIDATION'"
          )
          .get(tgMsgId, ownerId) as { c: number }
      ).c;
      if (stillPending === 0) {
        db.prepare(
          "UPDATE telegram_messages SET status = 'VALID_EXECUTED', updated_at = datetime('now') WHERE id = ? AND owner_user_id = ?"
        ).run(tgMsgId, ownerId);
      }
    }

    addLog({
      ownerUserId: ownerId,
      level: 'SUCCESS',
      category: 'TELEGRAM',
      accountId: Number(sig.master_account_id),
      signalId,
      actor: req.user?.name || 'Trader Maître',
      message: `Signal Telegram #${signalId} (${String(sig.symbol)}) validé et répliqué sur ${dispatchResult.executedCount} sous-compte(s)`,
    });

    evaluateTelegramPendingLastTpAutoClose(ownerId);
    broadcastSnapshot(ownerId);
    res.json({ ok: true, signalId, dispatchResult });
  }
);

app.post(
  '/api/signals/:id/reject',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const signalId = Number(req.params.id);
    const sig = db
      .prepare('SELECT * FROM signals WHERE id = ? AND owner_user_id = ?')
      .get(signalId, ownerId) as Record<string, unknown> | undefined;
    if (!sig) {
      res.status(404).json({ error: 'Ordre maître introuvable.' });
      return;
    }
    if (sig.status !== 'PENDING_VALIDATION') {
      res.status(400).json({ error: 'Seul un ordre en attente de validation peut être rejeté ici.' });
      return;
    }

    db.prepare(
      "UPDATE signals SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ? AND owner_user_id = ?"
    ).run(signalId, ownerId);

    const tgMsgId = sig.telegram_message_id ? Number(sig.telegram_message_id) : null;
    if (tgMsgId) {
      const remaining = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM signals WHERE telegram_message_id = ? AND owner_user_id = ? AND status IN ('PENDING_VALIDATION', 'ACTIVE', 'UPDATED')"
          )
          .get(tgMsgId, ownerId) as { c: number }
      ).c;
      if (remaining === 0) {
        db.prepare(
          "UPDATE telegram_messages SET status = 'REJECTED_MANUAL', updated_at = datetime('now') WHERE id = ? AND owner_user_id = ?"
        ).run(tgMsgId, ownerId);
      }
    }

    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

app.post(
  '/api/trades/:id/close',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const tradeId = Number(req.params.id);
    const tr = db
      .prepare(
        `SELECT t.*, a.is_simulated FROM trade_executions t
         JOIN mt5_accounts a ON a.id = t.account_id
         WHERE t.id = ? AND a.owner_user_id = ?`
      )
      .get(tradeId, ownerId) as Record<string, unknown> | undefined;
    if (!tr) {
      res.status(404).json({ error: 'Ordre introuvable.' });
      return;
    }
    if (tr.status !== 'OPEN' && tr.status !== 'PENDING') {
      res.status(400).json({ error: 'Cet ordre est déjà clôturé.' });
      return;
    }

    const accId = Number(tr.account_id);
    const sigId = Number(tr.signal_id);
    const tpIndex = Number(tr.tp_index || 1);
    const isSim = Boolean(tr.is_simulated);
    const totalLegsForAcc = (
      db
        .prepare('SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ?')
        .get(sigId, accId) as { c: number }
    ).c;
    const legComment = totalLegsForAcc > 1 ? `AM#${sigId}#TP${tpIndex}` : `AM#${sigId}`;

    const undeliveredOpen = !tr.execution_verified
      ? (db
          .prepare(
            `SELECT id FROM bridge_commands
             WHERE account_id = ? AND signal_id = ? AND action = 'OPEN' AND status = 'QUEUED'
               AND payload LIKE ? LIMIT 1`
          )
          .get(accId, sigId, `%"tradeExecutionId":${tradeId}%`) as { id: number } | undefined)
      : undefined;

    let immediate = false;
    if (undeliveredOpen) {
      db.prepare("UPDATE bridge_commands SET status = 'FAILED' WHERE id = ?").run(undeliveredOpen.id);
      db.prepare(
        "UPDATE trade_executions SET status = 'CANCELLED', pending_action = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tradeId);
      immediate = true;
    } else if (isSim) {
      db.prepare(
        "UPDATE trade_executions SET status = ?, pending_action = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tr.status === 'PENDING' ? 'CANCELLED' : 'CLOSED', tradeId);
      immediate = true;
    } else {
      const desiredAction = tr.status === 'PENDING' ? 'CANCEL' : 'CLOSE';
      db.prepare("UPDATE trade_executions SET pending_action = ?, last_error = '' WHERE id = ?").run(
        desiredAction,
        tradeId
      );
      db.prepare(
        `UPDATE bridge_commands
         SET status = 'FAILED'
         WHERE account_id = ? AND signal_id = ? AND action IN ('CLOSE', 'CANCEL') AND status IN ('QUEUED', 'DELIVERED')
           AND payload LIKE ?`
      ).run(accId, sigId, `%"tradeExecutionId":${tradeId}%`);
      db.prepare(
        `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
         VALUES (?, ?, ?, ?, 'QUEUED')`
      ).run(
        accId,
        sigId,
        desiredAction,
        JSON.stringify({
          signalId: sigId,
          tradeExecutionId: tradeId,
          tpIndex,
          ticket: tr.ticket,
          symbol: tr.symbol,
          orderType: tr.order_type,
          comment: legComment,
        })
      );
    }

    syncParentSignalsStatus([sigId], ownerId);
    recalculateAccountCounts(accId);
    recordEquitySnapshot(ownerId);

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'COPY_ENGINE',
      accountId: accId,
      signalId: sigId,
      actor: req.user?.name,
      message: immediate
        ? `Ticket ${String(tr.ticket)} (${String(tr.symbol)}) clôturé`
        : `Demande de clôture/annulation envoyée à MT5 pour ${String(tr.ticket)} (${String(tr.symbol)})`,
    });

    broadcastSnapshot(ownerId);
    res.json({ ok: true, pendingConfirmation: !immediate });
  }
);

// ================= TERMINAL ERRORS & LOGS (OWNER-SCOPED) =================
app.post(
  '/api/errors/:id/resolve',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const id = Number(req.params.id);
    db.prepare(
      "UPDATE terminal_errors SET resolved = 1, resolved_at = datetime('now') WHERE id = ? AND owner_user_id = ?"
    ).run(id, ownerId);
    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

app.post(
  '/api/errors/resolve-all',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    db.prepare(
      "UPDATE terminal_errors SET resolved = 1, resolved_at = datetime('now') WHERE resolved = 0 AND owner_user_id = ?"
    ).run(ownerId);
    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

app.get('/api/logs/export', requireAuth, requireActiveSubscription, (req: AuthedRequest, res) => {
  const ownerId = req.user!.id;
  const logs = db
    .prepare(
      `SELECT l.id, l.created_at, l.level, l.category, a.label as account_label, l.signal_id, l.actor, l.message, l.details
       FROM execution_logs l
       LEFT JOIN mt5_accounts a ON a.id = l.account_id
       WHERE COALESCE(l.owner_user_id, a.owner_user_id) = ?
       ORDER BY l.id DESC LIMIT 1000`
    )
    .all(ownerId) as Record<string, unknown>[];

  const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = ['ID', 'Horodatage', 'Niveau', 'Catégorie', 'Compte MT5', 'Signal', 'Acteur', 'Message', 'Détails'].join(',');
  const rows = logs.map((r) =>
    [r.id, r.created_at, r.level, r.category, r.account_label, r.signal_id, r.actor, r.message, r.details]
      .map(escapeCsv)
      .join(',')
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="account-manager-logs.csv"');
  res.send([header, ...rows].join('\n'));
});

app.delete(
  '/api/logs',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    db.prepare('DELETE FROM execution_logs WHERE owner_user_id = ?').run(ownerId);
    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'AUTH',
      actor: req.user?.name,
      message: 'Historique des journaux purgé par le Super Admin',
    });
    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

// ================= RBAC USERS ROUTES (SUPER ADMIN) =================
app.get('/api/users', requireAuth, requireRoles('super_admin'), (_req, res) => {
  const users = (db.prepare('SELECT * FROM users ORDER BY id ASC').all() as DbUser[]).map(serializeUser);
  res.json({ users });
});

app.post('/api/users', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const { name, email, phone = '', password, role } = req.body ?? {};
  const validRoles: UserRole[] = ['super_admin', 'master_trader', 'operator', 'viewer'];
  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Nom requis.' });
    return;
  }
  if (typeof email !== 'string' || !email.includes('@')) {
    res.status(400).json({ error: 'E-mail valide requis.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Mot de passe requis (min. 8 caractères).' });
    return;
  }
  if (!validRoles.includes(role)) {
    res.status(400).json({ error: 'Rôle RBAC invalide.' });
    return;
  }

  const cleanEmail = email.trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (exists) {
    res.status(409).json({ error: 'Un utilisateur existe déjà avec cet e-mail.' });
    return;
  }

  const matricule = generateUniqueMatricule(role === 'super_admin' ? 'AM-SA' : 'AM-26');
  const info = db
    .prepare(
      'INSERT INTO users (matricule, name, email, phone, password_hash, role, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
    )
    .run(matricule, name.trim(), cleanEmail, String(phone || '').trim(), hashPassword(password), role);

  const newUserId = Number(info.lastInsertRowid);
  if (role === 'master_trader') {
    db.prepare(
      `INSERT INTO subscriptions (user_id, profile_name, matricule, max_master_accounts, max_client_accounts, duration_days, payment_status, subscription_status)
       VALUES (?, 'Personnalisé', ?, 1, 5, 30, 'pending', 'pending_payment')`
    ).run(newUserId, matricule);
  }

  addLog({
    ownerUserId: req.user!.id,
    level: 'INFO',
    category: 'AUTH',
    actor: req.user?.name,
    message: `Nouvel utilisateur créé : ${name.trim()} (${role})`,
  });

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId) as DbUser;
  res.status(201).json({ user: serializeUser(created) });
});

app.patch('/api/users/:id', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  const { role, active } = req.body ?? {};
  const validRoles: UserRole[] = ['super_admin', 'master_trader', 'operator', 'viewer'];
  const nextRole = validRoles.includes(role) ? role : existing.role;
  const nextActive = active !== undefined ? (active ? 1 : 0) : existing.active;

  if (targetId === req.user?.id && (nextActive === 0 || nextRole !== 'super_admin')) {
    res.status(400).json({ error: 'Vous ne pouvez pas rétrograder ou désactiver votre propre session Super Admin.' });
    return;
  }

  db.prepare('UPDATE users SET role = ?, active = ? WHERE id = ?').run(nextRole, nextActive, targetId);
  if (nextActive === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  addLog({
    ownerUserId: req.user!.id,
    level: 'INFO',
    category: 'AUTH',
    actor: req.user?.name,
    message: `Droits mis à jour pour ${existing.name} : rôle=${nextRole}, actif=${Boolean(nextActive)}`,
  });

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser;
  res.json({ user: serializeUser(updated) });
});

app.delete('/api/users/:id', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user?.id) {
    res.status(400).json({ error: 'Impossible de supprimer votre propre compte connecté.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  res.json({ ok: true });
});

// ================= MQL5 BRIDGE & AUTOMATIC HEARTBEAT DETECTION =================
app.get('/api/bridge/ea-code/:accountId', requireAuth, requireActiveSubscription, (req: AuthedRequest, res) => {
  const ownerId = req.user!.id;
  const id = Number(req.params.accountId);
  const acc = db
    .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
    .get(id, ownerId) as Record<string, unknown> | undefined;
  if (!acc) {
    res.status(404).json({ error: 'Compte MT5 introuvable.' });
    return;
  }

  const defaultBackendUrl = (
    process.env.APP_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    `${req.protocol}://${req.get('host')}`
  ).replace(/\/+$/, '');
  const requestedUrl = typeof req.query.serverUrl === 'string' ? req.query.serverUrl.trim().replace(/\/+$/, '') : '';
  const isValidHttpUrl = /^https?:\/\/[^\s"'\\<>]+$/i.test(requestedUrl);
  let isFrontendVercelUrl = false;
  if (isValidHttpUrl) {
    try {
      isFrontendVercelUrl = new URL(requestedUrl).hostname.toLowerCase().endsWith('.vercel.app');
    } catch {
      isFrontendVercelUrl = false;
    }
  }
  const safeServerUrl =
    isValidHttpUrl && !isFrontendVercelUrl ? requestedUrl : defaultBackendUrl;

  const candidateToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const expectedHash = String(acc.bridge_token_hash || '');
  const queryTokenValid = Boolean(candidateToken) && hashBridgeToken(candidateToken) === expectedHash;
  const decryptedToken = !queryTokenValid
    ? decryptBridgeToken(acc.bridge_token_enc ? String(acc.bridge_token_enc) : '')
    : null;
  const storedTokenValid =
    Boolean(decryptedToken) && hashBridgeToken(decryptedToken!) === expectedHash;
  const resolvedToken = queryTokenValid ? candidateToken : storedTokenValid ? decryptedToken! : '';
  const tokenInjected = Boolean(resolvedToken);

  const code = generateMql5EaCode({
    serverUrl: safeServerUrl,
    accountRole: acc.role as 'master' | 'client',
    accountLabel: String(acc.label),
    login: String(acc.login),
    lotMode: acc.lot_mode as LotMode,
    lotValue: Number(acc.lot_value),
    maxLot: Number(acc.max_lot),
    riskBasis: acc.risk_basis as RiskBasis,
    bridgeTokenPlaceholder: tokenInjected
      ? resolvedToken
      : `${String(acc.bridge_token_prefix)} (régénérez le jeton une fois pour l'EA clé en main)`,
  });

  res.json({
    ok: true,
    filename: `AccountManager_${String(acc.role)}_${String(acc.login)}.mq5`,
    serverUrl: safeServerUrl,
    tokenInjected,
    needsTokenRotation: !tokenInjected,
    code,
    checklist: getBridgeChecklist(String(acc.label), safeServerUrl),
  });
});

app.get('/api/bridge/token-check/:accountId', requireAuth, requireActiveSubscription, (req: AuthedRequest, res) => {
  const ownerId = req.user!.id;
  const id = Number(req.params.accountId);
  const acc = db
    .prepare('SELECT id, role, label, login, bridge_token_hash, bridge_token_prefix, bridge_token_enc FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
    .get(id, ownerId) as Record<string, unknown> | undefined;
  if (!acc) {
    res.status(404).json({ error: 'Compte MT5 introuvable.' });
    return;
  }
  const expectedHash = String(acc.bridge_token_hash || '');
  const decrypted = decryptBridgeToken(acc.bridge_token_enc ? String(acc.bridge_token_enc) : '');
  const encDecryptsAndMatches = Boolean(decrypted && expectedHash && hashBridgeToken(decrypted) === expectedHash);
  const duplicates = db
    .prepare('SELECT id, label, role FROM mt5_accounts WHERE owner_user_id = ? AND login = ? ORDER BY id ASC')
    .all(ownerId, String(acc.login || '')) as Array<{ id: number; label: string; role: string }>;

  res.json({
    ok: true,
    accountId: Number(acc.id),
    login: String(acc.login || ''),
    role: String(acc.role || ''),
    tokenPrefix: String(acc.bridge_token_prefix || ''),
    hashPresent: Boolean(expectedHash),
    encDecryptsAndMatches,
    duplicateLoginCount: duplicates.length,
    duplicateLabels: duplicates.map((d) => `${d.label} (${d.role} #${d.id})`),
  });
});

function normalizeMt5Ticket(rawTicket: unknown): string {
  const s = String(rawTicket || '').trim();
  if (!s) return '';
  return s.startsWith('MT5-') ? s : `MT5-${s}`;
}

function parseSignalCommentTag(comment: string): { signalId: number; tpIndex: number | null } | null {
  const m = /^AM#(\d+)(?:#TP(\d+))?/i.exec(comment.trim());
  if (!m) return null;
  return {
    signalId: Number(m[1]),
    tpIndex: m[2] ? Number(m[2]) : null,
  };
}

function syncParentSignalsStatus(signalIds: Iterable<number>, ownerId: number) {
  for (const sigId of signalIds) {
    if (!sigId) continue;
    const sig = db
      .prepare('SELECT id, status FROM signals WHERE id = ? AND owner_user_id = ?')
      .get(sigId, ownerId) as { id: number; status: string } | undefined;
    if (!sig || sig.status === 'CLOSED' || sig.status === 'CANCELLED') continue;

    const rows = db
      .prepare('SELECT status FROM trade_executions WHERE signal_id = ?')
      .all(sigId) as { status: string }[];
    if (rows.length === 0) continue;

    const stillAlive = rows.some((r) => r.status === 'OPEN' || r.status === 'PENDING');
    if (!stillAlive) {
      const hasClosed = rows.some((r) => r.status === 'CLOSED');
      const nextStatus = hasClosed ? 'CLOSED' : 'CANCELLED';
      db.prepare("UPDATE signals SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
        nextStatus,
        sigId
      );
    }
  }
}

interface HeartbeatPositionItem {
  ticket?: unknown;
  identifier?: unknown;
  symbol?: unknown;
  type?: unknown;
  lot?: unknown;
  entry_price?: unknown;
  current_price?: unknown;
  sl?: unknown;
  tp?: unknown;
  profit?: unknown;
  swap?: unknown;
  commission?: unknown;
  comment?: unknown;
}

interface HeartbeatDealItem {
  position_id?: unknown;
  ticket?: unknown;
  symbol?: unknown;
  lot?: unknown;
  price?: unknown;
  profit?: unknown;
  swap?: unknown;
  commission?: unknown;
  comment?: unknown;
}

function findTradeForMt5Item(
  accountTrades: Record<string, unknown>[],
  matchedIds: Set<number>,
  rawTicket: unknown,
  rawComment: unknown,
  rawSymbol: unknown,
  rawIdentifier?: unknown,
  rawType?: unknown,
  isPendingList = false,
  accountRole?: string
): Record<string, unknown> | undefined {
  const normTicket = normalizeMt5Ticket(rawTicket);
  const normIdent = rawIdentifier ? normalizeMt5Ticket(rawIdentifier) : '';
  const rawStr = String(rawTicket || '').trim();
  const rawIdentStr = String(rawIdentifier || '').trim();
  const commentStr = String(rawComment || '').trim();
  const tag = parseSignalCommentTag(commentStr);

  // 1. Exact ticket or position identifier match
  if (normTicket || normIdent) {
    const byTicket = accountTrades.find((t) => {
      if (matchedIds.has(Number(t.id))) return false;
      const tt = String(t.ticket);
      return (
        (normTicket && (tt === normTicket || tt === rawStr)) ||
        (normIdent && (tt === normIdent || tt === rawIdentStr))
      );
    });
    if (byTicket) return byTicket;
  }

  // 2. AM#<signalId>(#TP<tpIndex>) comment match
  if (tag) {
    const byComment = accountTrades.find((t) => {
      if (matchedIds.has(Number(t.id))) return false;
      if (Number(t.signal_id) !== tag.signalId) return false;
      if (tag.tpIndex !== null && Number(t.tp_index || 1) !== tag.tpIndex) return false;
      return true;
    });
    if (byComment) return byComment;
    return undefined;
  }

  // 3. Fallback by unverified trade on same symbol (compatible status & direction only)
  // On Master, Step A already handles non-AM# items, so ignore explicit non-AM# manual comments here
  if (accountRole === 'master' && commentStr.length > 0) {
    return undefined;
  }

  const cleanType = String(rawType || '').trim().toUpperCase();
  const hasType = ['BUY', 'SELL', 'BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP'].includes(cleanType);
  const itemIsBuy = hasType ? isBuyDirection(cleanType as OrderType) : null;

  const cleanSym = String(rawSymbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanSym) {
    const bySym = accountTrades.find((t) => {
      if (matchedIds.has(Number(t.id))) return false;
      if (t.execution_verified) return false;
      if (isPendingList && t.status !== 'PENDING') return false;
      if (itemIsBuy !== null && isBuyDirection(String(t.order_type) as OrderType) !== itemIsBuy) {
        return false;
      }
      const tSym = String(t.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      return cleanSym.startsWith(tSym) || tSym.startsWith(cleanSym);
    });
    if (bySym) return bySym;
  }

  return undefined;
}

function findMasterSignalForEvent(
  ownerId: number,
  masterAccountId: number,
  rawTicket?: unknown,
  rawOrderTicket?: unknown,
  rawComment?: unknown
): { sig: Record<string, unknown>; masterTrade?: Record<string, unknown> } | null {
  const normTicket = normalizeMt5Ticket(rawTicket);
  const normOrderTicket = normalizeMt5Ticket(rawOrderTicket);
  const tag = parseSignalCommentTag(String(rawComment || ''));

  const candidateTickets = [normTicket, normOrderTicket].filter(Boolean);
  for (const tk of candidateTickets) {
    const tr = db
      .prepare(
        `SELECT * FROM trade_executions
         WHERE account_id = ? AND ticket = ? AND status IN ('OPEN', 'PENDING')
         ORDER BY id DESC LIMIT 1`
      )
      .get(masterAccountId, tk) as Record<string, unknown> | undefined;
    if (tr) {
      const sig = db
        .prepare("SELECT * FROM signals WHERE id = ? AND owner_user_id = ? AND status IN ('ACTIVE', 'UPDATED') LIMIT 1")
        .get(tr.signal_id, ownerId) as Record<string, unknown> | undefined;
      if (sig) return { sig, masterTrade: tr };
    }

    const sig = db
      .prepare(
        "SELECT * FROM signals WHERE master_ticket = ? AND owner_user_id = ? AND status IN ('ACTIVE', 'UPDATED') ORDER BY id DESC LIMIT 1"
      )
      .get(tk, ownerId) as Record<string, unknown> | undefined;
    if (sig) {
      const mTrade = db
        .prepare(
          "SELECT * FROM trade_executions WHERE signal_id = ? AND account_id = ? AND status IN ('OPEN', 'PENDING') ORDER BY id ASC LIMIT 1"
        )
        .get(sig.id, masterAccountId) as Record<string, unknown> | undefined;
      return { sig, masterTrade: mTrade };
    }
  }

  if (tag) {
    const sig = db
      .prepare(
        "SELECT * FROM signals WHERE id = ? AND owner_user_id = ? AND status IN ('ACTIVE', 'UPDATED') LIMIT 1"
      )
      .get(tag.signalId, ownerId) as Record<string, unknown> | undefined;
    if (sig) {
      const mTrade = (
        tag.tpIndex !== null
          ? db
              .prepare(
                "SELECT * FROM trade_executions WHERE signal_id = ? AND account_id = ? AND tp_index = ? AND status IN ('OPEN', 'PENDING') LIMIT 1"
              )
              .get(sig.id, masterAccountId, tag.tpIndex)
          : db
              .prepare(
                "SELECT * FROM trade_executions WHERE signal_id = ? AND account_id = ? AND status IN ('OPEN', 'PENDING') ORDER BY id ASC LIMIT 1"
              )
              .get(sig.id, masterAccountId)
      ) as Record<string, unknown> | undefined;
      return { sig, masterTrade: mTrade };
    }
  }

  return null;
}

function propagateMasterModifyToClients(params: {
  ownerId: number;
  masterAccountId: number;
  sig: Record<string, unknown>;
  masterTrade?: Record<string, unknown>;
  nextEntry: number;
  nextSl: number | null;
  nextTp: number | null;
  sourceLabel: string;
}) {
  const { ownerId, masterAccountId, sig, masterTrade, nextEntry, nextSl, nextTp, sourceLabel } = params;
  const sigId = Number(sig.id);
  const sigTpMode = String(sig.tp_mode || 'split_lot') as TpMode;

  const masterLegsCount = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ? AND status IN ('OPEN', 'PENDING')"
      )
      .get(sigId, masterAccountId) as { c: number }
  ).c;

  const targetTpIdx =
    masterLegsCount > 1 && masterTrade ? Number(masterTrade.tp_index || 1) : null;

  if (targetTpIdx === 2) {
    db.prepare(
      "UPDATE signals SET entry_price = ?, sl = ?, tp2 = ?, status = 'UPDATED', updated_at = datetime('now') WHERE id = ?"
    ).run(nextEntry, nextSl, nextTp, sigId);
  } else if (targetTpIdx === 3) {
    db.prepare(
      "UPDATE signals SET entry_price = ?, sl = ?, tp3 = ?, status = 'UPDATED', updated_at = datetime('now') WHERE id = ?"
    ).run(nextEntry, nextSl, nextTp, sigId);
  } else if (sigTpMode === 'partial_close') {
    const hasTp3 = sig.tp3 !== null && Number(sig.tp3) > 0;
    const hasTp2 = sig.tp2 !== null && Number(sig.tp2) > 0;
    if (hasTp3) {
      db.prepare(
        "UPDATE signals SET entry_price = ?, sl = ?, tp3 = ?, status = 'UPDATED', updated_at = datetime('now') WHERE id = ?"
      ).run(nextEntry, nextSl, nextTp, sigId);
    } else if (hasTp2) {
      db.prepare(
        "UPDATE signals SET entry_price = ?, sl = ?, tp2 = ?, status = 'UPDATED', updated_at = datetime('now') WHERE id = ?"
      ).run(nextEntry, nextSl, nextTp, sigId);
    } else {
      db.prepare(
        "UPDATE signals SET entry_price = ?, sl = ?, tp1 = ?, status = 'UPDATED', updated_at = datetime('now') WHERE id = ?"
      ).run(nextEntry, nextSl, nextTp, sigId);
    }
  } else {
    db.prepare(
      "UPDATE signals SET entry_price = ?, sl = ?, tp1 = ?, status = 'UPDATED', updated_at = datetime('now') WHERE id = ?"
    ).run(nextEntry, nextSl, nextTp, sigId);
  }

  const updatedSig = db.prepare('SELECT * FROM signals WHERE id = ?').get(sigId) as Record<string, unknown>;
  const activeTrades = (
    targetTpIdx !== null
      ? db
          .prepare(
            "SELECT * FROM trade_executions WHERE signal_id = ? AND tp_index = ? AND status IN ('OPEN', 'PENDING')"
          )
          .all(sigId, targetTpIdx)
      : db
          .prepare("SELECT * FROM trade_executions WHERE signal_id = ? AND status IN ('OPEN', 'PENDING')")
          .all(sigId)
  ) as Record<string, unknown>[];

  const legCountByAccount = new Map<number, number>();
  for (const tr of activeTrades) {
    const aid = Number(tr.account_id);
    legCountByAccount.set(aid, (legCountByAccount.get(aid) || 0) + 1);
  }

  let propagatedClients = 0;
  for (const tr of activeTrades) {
    const trAccId = Number(tr.account_id);
    const updatedTrEntry = tr.status === 'PENDING' ? nextEntry : Number(tr.entry_price);
    const tpIdx = Number(tr.tp_index || 1);
    const totalForAcc = (
      db
        .prepare('SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ?')
        .get(sigId, trAccId) as { c: number }
    ).c;
    const legComment = totalForAcc > 1 ? `AM#${sigId}#TP${tpIdx}` : `AM#${sigId}`;

    if (sigTpMode === 'partial_close') {
      const sTp1 = updatedSig.tp1 !== null ? Number(updatedSig.tp1) : null;
      const sTp2 = updatedSig.tp2 !== null ? Number(updatedSig.tp2) : null;
      const sTp3 = updatedSig.tp3 !== null ? Number(updatedSig.tp3) : null;
      db.prepare(
        'UPDATE trade_executions SET entry_price = ?, sl = ?, tp1 = ?, tp2 = ?, tp3 = ? WHERE id = ?'
      ).run(updatedTrEntry, nextSl, sTp1, sTp2, sTp3, tr.id);

      if (trAccId !== masterAccountId) {
        const clientAcc = db
          .prepare('SELECT is_simulated FROM mt5_accounts WHERE id = ?')
          .get(trAccId) as { is_simulated: number } | undefined;
        if (!clientAcc?.is_simulated) {
          db.prepare(
            `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
             VALUES (?, ?, 'MODIFY', ?, 'QUEUED')`
          ).run(
            trAccId,
            sigId,
            JSON.stringify({
              signalId: sigId,
              tradeExecutionId: Number(tr.id),
              tpIndex: tpIdx,
              tpMode: 'partial_close',
              ticket: tr.ticket,
              symbol: tr.symbol,
              orderType: tr.order_type,
              entryPrice: updatedTrEntry,
              sl: nextSl,
              tp1: sTp1,
              tp2: sTp2,
              tp3: sTp3,
              comment: legComment,
            })
          );
        }
        propagatedClients++;
      }
    } else {
      // Keep client leg's specific TP if master is single-leg but client has TP2/TP3, unless tp1 was the only TP
      const legTp =
        targetTpIdx !== null
          ? nextTp
          : tpIdx === 1 || (updatedSig.tp2 === null && updatedSig.tp3 === null)
            ? nextTp
            : tpIdx === 2
              ? (updatedSig.tp2 !== null ? Number(updatedSig.tp2) : nextTp)
              : (updatedSig.tp3 !== null ? Number(updatedSig.tp3) : nextTp);

      db.prepare('UPDATE trade_executions SET entry_price = ?, sl = ?, tp1 = ? WHERE id = ?').run(
        updatedTrEntry,
        nextSl,
        legTp,
        tr.id
      );

      if (trAccId !== masterAccountId) {
        const clientAcc = db
          .prepare('SELECT is_simulated FROM mt5_accounts WHERE id = ?')
          .get(trAccId) as { is_simulated: number } | undefined;
        if (!clientAcc?.is_simulated) {
          db.prepare(
            `INSERT INTO bridge_commands (account_id, signal_id, action, payload, status)
             VALUES (?, ?, 'MODIFY', ?, 'QUEUED')`
          ).run(
            trAccId,
            sigId,
            JSON.stringify({
              signalId: sigId,
              tradeExecutionId: Number(tr.id),
              tpIndex: tpIdx,
              tpMode: sigTpMode,
              ticket: tr.ticket,
              symbol: tr.symbol,
              orderType: tr.order_type,
              entryPrice: updatedTrEntry,
              sl: nextSl,
              tp1: legTp,
              tp2: null,
              tp3: null,
              comment: legComment,
            })
          );
        }
        propagatedClients++;
      }
    }
  }

  addLog({
    ownerUserId: ownerId,
    level: 'INFO',
    category: 'COPY_ENGINE',
    accountId: masterAccountId,
    signalId: sigId,
    actor: sourceLabel,
    message: `Modification SL/TP sur Maître (${String(sig.symbol)}) propagée sur ${propagatedClients} position(s) client(s)`,
  });
}

function approxDiffers(a: number | null | undefined, b: number | null | undefined): boolean {
  const va = a !== null && a !== undefined && Number(a) > 0 ? Number(a) : 0;
  const vb = b !== null && b !== undefined && Number(b) > 0 ? Number(b) : 0;
  return Math.abs(va - vb) > 1e-5;
}

function reconcileAccountTradesFromHeartbeat(
  accountId: number,
  ownerId: number,
  accountRole: string,
  positionsInput: unknown,
  ordersInput: unknown,
  dealsInput: unknown
) {
  const hasPositionsArray = Array.isArray(positionsInput);
  const hasOrdersArray = Array.isArray(ordersInput);
  if (!hasPositionsArray && !hasOrdersArray) return;

  const positions = hasPositionsArray ? (positionsInput as HeartbeatPositionItem[]) : [];
  const orders = hasOrdersArray ? (ordersInput as HeartbeatPositionItem[]) : [];
  const deals = Array.isArray(dealsInput) ? (dealsInput as HeartbeatDealItem[]) : [];

  // Step A (Master only): Import & replicate active valid MT5 Master positions/orders not yet tracked (Q2)
  if (accountRole === 'master') {
    const selectedClients = (
      db
        .prepare(
          "SELECT id FROM mt5_accounts WHERE role = 'client' AND copy_enabled = 1 AND direct_copy_selected = 1 AND owner_user_id = ?"
        )
        .all(ownerId) as { id: number }[]
    ).map((r) => r.id);

    const importIfMissingMasterItem = (item: HeartbeatPositionItem, isPendingItem: boolean) => {
      const normTicket = normalizeMt5Ticket(item.ticket);
      const normIdent = item.identifier ? normalizeMt5Ticket(item.identifier) : '';
      const cleanSym = String(item.symbol || '').trim().toUpperCase();
      const rawType = String(item.type || '').trim().toUpperCase();
      const lotVal = Number(item.lot);
      const entryVal = Number(item.entry_price);
      const cmtStr = String(item.comment || '').trim();

      if (!normTicket || !cleanSym || !Number.isFinite(lotVal) || lotVal < 0.01 || !Number.isFinite(entryVal) || entryVal <= 0) {
        return;
      }
      const validTypes: OrderType[] = isPendingItem
        ? ['BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP']
        : ['BUY', 'SELL'];
      if (!validTypes.includes(rawType as OrderType)) return;

      const tag = parseSignalCommentTag(cmtStr);
      if (tag) {
        const existingTagSig = db
          .prepare('SELECT id FROM signals WHERE id = ? AND owner_user_id = ? LIMIT 1')
          .get(tag.signalId, ownerId);
        if (existingTagSig) return; // Déjà connu (actif ou déjà archivé côté Web)
      }

      const existingTrade = db
        .prepare(
          'SELECT id FROM trade_executions WHERE account_id = ? AND ticket IN (?, ?) LIMIT 1'
        )
        .get(accountId, normTicket, normIdent || normTicket);
      if (existingTrade) return;

      const existingSig = db
        .prepare('SELECT id FROM signals WHERE master_ticket IN (?, ?) AND owner_user_id = ? LIMIT 1')
        .get(normTicket, normIdent || normTicket, ownerId);
      if (existingSig) return;

      const slVal = item.sl !== undefined && Number(item.sl) > 0 ? Number(item.sl) : null;
      const tpVal = item.tp !== undefined && Number(item.tp) > 0 ? Number(item.tp) : null;
      const orderType = rawType as OrderType;

      if (isPendingItem) {
        const priceErr = validateSignalPrices({
          orderType,
          entryPrice: entryVal,
          sl: slVal,
          tp1: tpVal,
          tp2: null,
          tp3: null,
        });
        if (priceErr) return; // Ordre en attente invalide -> ignorer (Q2)
      }

      const info = db
        .prepare(
          `INSERT INTO signals (owner_user_id, master_account_id, master_ticket, symbol, order_type, lot, entry_price, sl, tp1, comment, status, target_account_ids, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
        )
        .run(
          ownerId,
          accountId,
          normTicket,
          cleanSym,
          orderType,
          lotVal,
          entryVal,
          slVal,
          tpVal,
          cmtStr || 'MT5 Master Sync',
          JSON.stringify(selectedClients),
          ownerId
        );
      const signalId = Number(info.lastInsertRowid);
      const dispatch = dispatchSignalToTargets(
        signalId,
        selectedClients,
        'Sync MT5 Maître (Heartbeat)',
        'MT5_MASTER_EA'
      );
      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'COPY_ENGINE',
        accountId,
        signalId,
        actor: 'Heartbeat MT5 Maître',
        message: `Ordre MT5 Maître actif (${normTicket} ${orderType} ${lotVal.toFixed(2)} ${cleanSym}) importé et répliqué sur ${dispatch.executedCount} sous-compte(s)`,
      });
    };

    const masterAccRow = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ?')
      .get(accountId) as Record<string, unknown> | undefined;
    const masterDailyLocked = masterAccRow ? isAccountDailyTradingBlocked(masterAccRow) : false;

    if (!masterDailyLocked) {
      for (const pos of positions) {
        importIfMissingMasterItem(pos, false);
      }
      for (const ord of orders) {
        importIfMissingMasterItem(ord, true);
      }
    }
  }

  const activeTrades = db
    .prepare("SELECT * FROM trade_executions WHERE account_id = ? AND status IN ('OPEN', 'PENDING')")
    .all(accountId) as Record<string, unknown>[];

  if (activeTrades.length === 0) return;

  const matchedIds = new Set<number>();
  const touchedSignalIds = new Set<number>();

  // Step B1. Reconcile active MT5 positions
  for (const pos of positions) {
    const matched = findTradeForMt5Item(
      activeTrades,
      matchedIds,
      pos.ticket,
      pos.comment,
      pos.symbol,
      pos.identifier,
      pos.type,
      false,
      accountRole
    );
    if (!matched) continue;

    const tid = Number(matched.id);
    const sigId = Number(matched.signal_id);
    matchedIds.add(tid);
    touchedSignalIds.add(sigId);

    const normTicket = normalizeMt5Ticket(pos.ticket) || String(matched.ticket);
    const entryPrice = Number(pos.entry_price);
    const currentPrice = Number(pos.current_price);
    const hasPosSl = pos.sl !== undefined && Number(pos.sl) >= 0;
    const hasPosTp = pos.tp !== undefined && Number(pos.tp) >= 0;
    const slVal = hasPosSl ? (Number(pos.sl) > 0 ? Number(pos.sl) : null) : (matched.sl !== null ? Number(matched.sl) : null);
    const tpVal = hasPosTp ? (Number(pos.tp) > 0 ? Number(pos.tp) : null) : (matched.tp1 !== null ? Number(matched.tp1) : null);
    const profitVal = Number.isFinite(Number(pos.profit)) ? Number(pos.profit) : Number(matched.profit);
    const swapVal = Number.isFinite(Number(pos.swap)) ? Number(pos.swap) : Number(matched.swap);
    const commVal = Number.isFinite(Number(pos.commission)) ? Number(pos.commission) : Number(matched.commission);
    const nextEntry = Number.isFinite(entryPrice) && entryPrice > 0 ? entryPrice : Number(matched.entry_price);
    const nextCurrent = Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : Number(matched.current_price);

    const prevSl = matched.sl !== null ? Number(matched.sl) : null;
    const prevTp = matched.tp1 !== null ? Number(matched.tp1) : null;
    const isSingleTpLeg = matched.tp2 === null && matched.tp3 === null;

    const spec = getSymbolSpec(String(matched.symbol || ''));
    const buy = isBuyDirection(String(matched.order_type) as OrderType);
    const livePips =
      Number.isFinite(nextCurrent) && nextCurrent > 0 && Number.isFinite(nextEntry) && nextEntry > 0
        ? (buy ? nextCurrent - nextEntry : nextEntry - nextCurrent) / spec.pipSize
        : 0;
    const prevPeakPips = Number(matched.peak_profit_pips || 0);
    const prevPeakPrice =
      matched.peak_price !== null && matched.peak_price !== undefined ? Number(matched.peak_price) : null;
    const nextPeakPips = livePips > prevPeakPips && livePips > 0 ? Number(livePips.toFixed(2)) : prevPeakPips;
    const nextPeakPrice =
      livePips > prevPeakPips && livePips > 0
        ? nextCurrent
        : prevPeakPrice === null && livePips > 0
          ? nextCurrent
          : prevPeakPrice;

    const hasPendingModForTrade = Boolean(
      db
        .prepare(
          `SELECT id FROM bridge_commands
           WHERE account_id = ? AND signal_id = ? AND action = 'MODIFY' AND status IN ('QUEUED', 'DELIVERED')
             AND payload LIKE ? LIMIT 1`
        )
        .get(accountId, sigId, `%"tradeExecutionId":${tid}%`)
    );
    const persistedSlVal = hasPendingModForTrade ? prevSl : slVal;

    db.prepare(
      `UPDATE trade_executions
       SET ticket = ?, status = 'OPEN', execution_verified = 1, last_error = '',
           entry_price = ?, current_price = ?, sl = ?,
           tp1 = CASE WHEN tp2 IS NULL AND tp3 IS NULL THEN ? ELSE tp1 END,
           profit = ?, swap = ?, commission = ?,
           peak_price = ?, peak_profit_pips = ?
       WHERE id = ?`
    ).run(
      normTicket,
      nextEntry,
      nextCurrent,
      persistedSlVal,
      tpVal,
      profitVal,
      swapVal,
      commVal,
      nextPeakPrice,
      nextPeakPips,
      tid
    );

    if (accountRole === 'master') {
      db.prepare(
        "UPDATE signals SET master_ticket = COALESCE(NULLIF(master_ticket, ''), ?) WHERE id = ? AND owner_user_id = ?"
      ).run(normTicket, sigId, ownerId);

      // Detect SL/TP drift on Master position (when OnTradeTransaction missed a modify)
      const pendingModCmd = db
        .prepare(
          "SELECT id FROM bridge_commands WHERE account_id = ? AND signal_id = ? AND action = 'MODIFY' AND status IN ('QUEUED', 'DELIVERED') LIMIT 1"
        )
        .get(accountId, sigId);
      const tpChanged = isSingleTpLeg && hasPosTp && approxDiffers(tpVal, prevTp);
      const slChanged = hasPosSl && approxDiffers(slVal, prevSl);
      if (!pendingModCmd && (slChanged || tpChanged) && matched.execution_verified) {
        const sigRow = db.prepare('SELECT * FROM signals WHERE id = ?').get(sigId) as Record<string, unknown> | undefined;
        if (sigRow && (sigRow.status === 'ACTIVE' || sigRow.status === 'UPDATED')) {
          propagateMasterModifyToClients({
            ownerId,
            masterAccountId: accountId,
            sig: sigRow,
            masterTrade: matched,
            nextEntry,
            nextSl: slVal,
            nextTp: isSingleTpLeg ? tpVal : prevTp,
            sourceLabel: 'Sync MT5 Maître (Heartbeat)',
          });
        }
      }
    }

    if (matched.status === 'PENDING') {
      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'COPY_ENGINE',
        accountId,
        signalId: sigId,
        actor: 'EA MQL5',
        message: `Ordre en attente ${normTicket} (${String(matched.symbol)}) déclenché sur MT5 @ ${nextEntry}`,
      });
    }
  }

  // Step B2. Reconcile live MT5 pending orders
  for (const ord of orders) {
    const matched = findTradeForMt5Item(
      activeTrades,
      matchedIds,
      ord.ticket,
      ord.comment,
      ord.symbol,
      undefined,
      ord.type,
      true,
      accountRole
    );
    if (!matched) continue;

    const tid = Number(matched.id);
    const sigId = Number(matched.signal_id);
    matchedIds.add(tid);
    touchedSignalIds.add(sigId);

    const normTicket = normalizeMt5Ticket(ord.ticket) || String(matched.ticket);
    const entryPrice = Number(ord.entry_price);
    const currentPrice = Number(ord.current_price);
    const hasOrdSl = ord.sl !== undefined && Number(ord.sl) >= 0;
    const hasOrdTp = ord.tp !== undefined && Number(ord.tp) >= 0;
    const slVal = hasOrdSl ? (Number(ord.sl) > 0 ? Number(ord.sl) : null) : (matched.sl !== null ? Number(matched.sl) : null);
    const tpVal = hasOrdTp ? (Number(ord.tp) > 0 ? Number(ord.tp) : null) : (matched.tp1 !== null ? Number(matched.tp1) : null);
    const nextEntry = Number.isFinite(entryPrice) && entryPrice > 0 ? entryPrice : Number(matched.entry_price);
    const nextCurrent = Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : Number(matched.current_price);

    const prevEntry = Number(matched.entry_price);
    const prevSl = matched.sl !== null ? Number(matched.sl) : null;
    const prevTp = matched.tp1 !== null ? Number(matched.tp1) : null;
    const isSingleTpLeg = matched.tp2 === null && matched.tp3 === null;

    db.prepare(
      `UPDATE trade_executions
       SET ticket = ?, status = 'PENDING', execution_verified = 1, last_error = '',
           entry_price = ?, current_price = ?, sl = ?,
           tp1 = CASE WHEN tp2 IS NULL AND tp3 IS NULL THEN ? ELSE tp1 END,
           profit = 0
       WHERE id = ?`
    ).run(normTicket, nextEntry, nextCurrent, slVal, tpVal, tid);

    if (accountRole === 'master') {
      db.prepare(
        "UPDATE signals SET master_ticket = COALESCE(NULLIF(master_ticket, ''), ?) WHERE id = ? AND owner_user_id = ?"
      ).run(normTicket, sigId, ownerId);

      const pendingModCmd = db
        .prepare(
          "SELECT id FROM bridge_commands WHERE account_id = ? AND signal_id = ? AND action = 'MODIFY' AND status IN ('QUEUED', 'DELIVERED') LIMIT 1"
        )
        .get(accountId, sigId);
      const entryChanged = approxDiffers(nextEntry, prevEntry);
      const slChanged = hasOrdSl && approxDiffers(slVal, prevSl);
      const tpChanged = isSingleTpLeg && hasOrdTp && approxDiffers(tpVal, prevTp);
      if (!pendingModCmd && (entryChanged || slChanged || tpChanged) && matched.execution_verified) {
        const sigRow = db.prepare('SELECT * FROM signals WHERE id = ?').get(sigId) as Record<string, unknown> | undefined;
        if (sigRow && (sigRow.status === 'ACTIVE' || sigRow.status === 'UPDATED')) {
          propagateMasterModifyToClients({
            ownerId,
            masterAccountId: accountId,
            sig: sigRow,
            masterTrade: matched,
            nextEntry,
            nextSl: slVal,
            nextTp: isSingleTpLeg ? tpVal : prevTp,
            sourceLabel: 'Sync MT5 Maître (Heartbeat)',
          });
        }
      }
    }
  }

  // Step C. Reconcile verified trades (or pending_action closes) that are no longer open/pending on MT5
  const masterLegsBySignal = new Map<number, number>();
  if (accountRole === 'master') {
    for (const tr of activeTrades) {
      const sid = Number(tr.signal_id);
      masterLegsBySignal.set(sid, (masterLegsBySignal.get(sid) || 0) + 1);
    }
  }

  for (const tr of activeTrades) {
    const tid = Number(tr.id);
    if (matchedIds.has(tid)) continue;

    const sigId = Number(tr.signal_id);
    const hasPendingOpenCmd = db
      .prepare(
        `SELECT id FROM bridge_commands
         WHERE account_id = ? AND signal_id = ? AND action = 'OPEN' AND status IN ('QUEUED', 'DELIVERED')
           AND payload LIKE ? LIMIT 1`
      )
      .get(accountId, sigId, `%"tradeExecutionId":${tid}%`);

    if (!tr.execution_verified && hasPendingOpenCmd) continue;
    if (!tr.execution_verified && tr.pending_action !== 'CLOSE' && tr.pending_action !== 'CANCEL') continue;

    const trTicket = String(tr.ticket);
    const rawTicket = trTicket.replace(/^MT5-/, '');
    const tpIdx = Number(tr.tp_index || 1);

    const dealMatch = deals.find((d) => {
      const posIdNorm = normalizeMt5Ticket(d.position_id);
      const dTicketNorm = normalizeMt5Ticket(d.ticket);
      if (posIdNorm === trTicket || String(d.position_id || '') === rawTicket || dTicketNorm === trTicket) {
        return true;
      }
      const tag = parseSignalCommentTag(String(d.comment || ''));
      if (tag && tag.signalId === sigId && (tag.tpIndex === null || tag.tpIndex === tpIdx)) {
        return true;
      }
      return false;
    });

    // Mark any pending CLOSE/CANCEL command for this trade as confirmed EXECUTED
    db.prepare(
      `UPDATE bridge_commands
       SET status = 'EXECUTED'
       WHERE account_id = ? AND signal_id = ? AND action IN ('CLOSE', 'CANCEL') AND status IN ('QUEUED', 'DELIVERED')
         AND payload LIKE ?`
    ).run(accountId, sigId, `%"tradeExecutionId":${tid}%`);

    let closedOrCancelled = false;
    if (dealMatch) {
      const exitPrice = Number(dealMatch.price);
      const finalProfit = Number.isFinite(Number(dealMatch.profit)) ? Number(dealMatch.profit) : Number(tr.profit);
      const finalSwap = Number.isFinite(Number(dealMatch.swap)) ? Number(dealMatch.swap) : Number(tr.swap);
      const finalComm = Number.isFinite(Number(dealMatch.commission))
        ? Number(dealMatch.commission)
        : Number(tr.commission);
      db.prepare(
        `UPDATE trade_executions
         SET status = 'CLOSED', pending_action = '', last_error = '', current_price = ?, profit = ?, swap = ?, commission = ?, closed_at = datetime('now')
         WHERE id = ?`
      ).run(
        Number.isFinite(exitPrice) && exitPrice > 0 ? exitPrice : Number(tr.current_price),
        finalProfit,
        finalSwap,
        finalComm,
        tid
      );
      touchedSignalIds.add(sigId);
      closedOrCancelled = true;
    } else if (tr.status === 'OPEN' && hasPositionsArray) {
      db.prepare(
        "UPDATE trade_executions SET status = 'CLOSED', pending_action = '', last_error = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tid);
      touchedSignalIds.add(sigId);
      closedOrCancelled = true;
    } else if (tr.status === 'PENDING' && hasOrdersArray && hasPositionsArray) {
      db.prepare(
        "UPDATE trade_executions SET status = 'CANCELLED', pending_action = '', last_error = '', closed_at = datetime('now') WHERE id = ?"
      ).run(tid);
      touchedSignalIds.add(sigId);
      closedOrCancelled = true;
    }

    // Cascade close/cancel to client sub-accounts if Master order disappeared from MT5!
    // Exception: if Master was closed solely due to Master's own daily profit limit (clients still have no pending_action), keep clients independent.
    if (closedOrCancelled && accountRole === 'master') {
      const masterAccCheck = db
        .prepare('SELECT * FROM mt5_accounts WHERE id = ?')
        .get(accountId) as Record<string, unknown> | undefined;
      const clientAlsoClosing = Boolean(
        db
          .prepare(
            "SELECT id FROM trade_executions WHERE signal_id = ? AND account_id != ? AND pending_action IN ('CLOSE', 'CANCEL') LIMIT 1"
          )
          .get(sigId, accountId)
      );
      const isMasterDailySelfClose =
        Boolean(masterAccCheck && isAccountDailyTradingBlocked(masterAccCheck)) &&
        (tr.pending_action === 'CLOSE' || tr.pending_action === 'CANCEL') &&
        !clientAlsoClosing;

      if (!isMasterDailySelfClose) {
        const multiMasterLegs = (masterLegsBySignal.get(sigId) || 1) > 1;
        closeSignalExecutions(sigId, 'Sync MT5 Maître (Heartbeat)', {
          masterAlreadyClosed: true,
          targetTpIndex: multiMasterLegs ? tpIdx : null,
        });
      }
    }
  }

  if (touchedSignalIds.size > 0) {
    syncParentSignalsStatus(touchedSignalIds, ownerId);
  }
}

function processEaHeartbeat(
  acc: Record<string, unknown>,
  body: {
    login?: unknown;
    balance?: unknown;
    equity?: unknown;
    margin_free?: unknown;
    currency?: unknown;
    leverage?: unknown;
    open_positions?: unknown;
    pending_orders?: unknown;
    mt5_open?: unknown;
    quotes?: unknown;
    positions?: unknown;
    orders?: unknown;
    history_deals?: unknown;
    available_symbols?: unknown;
    public_ip?: unknown;
  },
  actorLabel = 'EA MQL5'
) {
  const id = Number(acc.id);
  const ownerId = Number(acc.owner_user_id);
  const wasClosed = !acc.mt5_open;
  const wasUnsynced = !acc.balance_synced;

  // Ingest available MT5 terminal symbols & live broker quotes (preserving Deriv spaces/parentheses)
  if (ownerId) {
    const discoveredSymbols = new Set<string>(tenantMt5Symbols.get(ownerId) || []);
    let catalogChanged = false;
    const recordBrokerSym = (raw: unknown) => {
      const s = String(raw || '').trim();
      if (s && s.length <= 48 && !discoveredSymbols.has(s)) {
        discoveredSymbols.add(s);
        catalogChanged = true;
      }
    };
    if (Array.isArray(body.available_symbols)) {
      for (const s of body.available_symbols) recordBrokerSym(s);
    }
    if (Array.isArray(body.positions)) {
      for (const p of body.positions) {
        if (p && typeof p === 'object') recordBrokerSym((p as Record<string, unknown>).symbol);
      }
    }
    if (Array.isArray(body.orders)) {
      for (const o of body.orders) {
        if (o && typeof o === 'object') recordBrokerSym((o as Record<string, unknown>).symbol);
      }
    }

    if (body.quotes && typeof body.quotes === 'object' && !Array.isArray(body.quotes)) {
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const existingMap = tenantMt5Quotes.get(ownerId) || {};
      let quotesUpdated = false;
      for (const [rawSym, rawTick] of Object.entries(body.quotes as Record<string, unknown>)) {
        const exactSym = rawSym.trim();
        if (!exactSym || !rawTick || typeof rawTick !== 'object') continue;
        recordBrokerSym(exactSym);
        const tickObj = rawTick as Record<string, unknown>;
        const bid = Number(tickObj.bid);
        const ask = Number(tickObj.ask);
        if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue;

        const canonicalSym = normalizeTradingSymbol(exactSym) || exactSym.toUpperCase();
        const exactUpper = exactSym.toUpperCase();
        const keysToUpdate = exactUpper !== canonicalSym ? [canonicalSym, exactUpper] : [canonicalSym];
        for (const k of keysToUpdate) {
          if (acc.role === 'master' || !existingMap[k] || nowMs - existingMap[k].updatedAtMs > 8000) {
            existingMap[k] = { bid, ask, updatedAt: nowIso, updatedAtMs: nowMs };
            quotesUpdated = true;
          }
        }
      }
      if (quotesUpdated) {
        tenantMt5Quotes.set(ownerId, existingMap);
        evaluateTelegramPendingLastTpAutoClose(ownerId);
        broadcastMarketTicks(ownerId);
      }
    }

    if (catalogChanged) {
      tenantMt5Symbols.set(ownerId, Array.from(discoveredSymbols).slice(0, 200));
    }
  }

  const parsedBal = Number(body.balance);
  const parsedEq = Number(body.equity);
  const parsedMargin = Number(body.margin_free);
  const parsedLev = Number(body.leverage);
  const parsedOpen = Number(body.open_positions);
  const parsedPend = Number(body.pending_orders);

  const newBalance = body.balance !== undefined && Number.isFinite(parsedBal) ? parsedBal : Number(acc.balance);
  const newEquity = body.equity !== undefined && Number.isFinite(parsedEq) ? parsedEq : Number(acc.equity);
  const newMarginFree =
    body.margin_free !== undefined && Number.isFinite(parsedMargin) ? parsedMargin : Number(acc.margin_free);
  const newCurrency = body.currency ? String(body.currency).toUpperCase().slice(0, 6) : String(acc.currency);
  const newLeverage =
    body.leverage !== undefined && Number.isFinite(parsedLev) ? Math.max(1, Math.round(parsedLev)) : Number(acc.leverage ?? 100);
  const newOpenPos =
    body.open_positions !== undefined && Number.isFinite(parsedOpen) ? Math.max(0, Math.round(parsedOpen)) : Number(acc.open_positions);
  const newPending =
    body.pending_orders !== undefined && Number.isFinite(parsedPend) ? Math.max(0, Math.round(parsedPend)) : Number(acc.pending_orders);
  const isOpen = body.mt5_open !== undefined ? Boolean(body.mt5_open) : true;
  const validPublicIp = normalizePublicIp(body.public_ip);
  const currentPublicIp = String(acc.public_ip || '').trim();
  const shouldUpdateIp = Boolean(validPublicIp && validPublicIp !== currentPublicIp);

  if (shouldUpdateIp && validPublicIp) {
    db.prepare(
      `UPDATE mt5_accounts
       SET balance = ?, equity = ?, margin_free = ?, currency = ?, leverage = ?,
           open_positions = ?, pending_orders = ?, mt5_open = ?, balance_synced = 1,
           is_simulated = 0, public_ip = ?, public_ip_updated_at = ?, last_heartbeat_at = datetime('now')
       WHERE id = ?`
    ).run(
      newBalance,
      newEquity,
      newMarginFree,
      newCurrency,
      newLeverage,
      newOpenPos,
      newPending,
      isOpen ? 1 : 0,
      validPublicIp,
      new Date().toISOString(),
      id
    );
  } else {
    db.prepare(
      `UPDATE mt5_accounts
       SET balance = ?, equity = ?, margin_free = ?, currency = ?, leverage = ?,
           open_positions = ?, pending_orders = ?, mt5_open = ?, balance_synced = 1,
           is_simulated = 0, last_heartbeat_at = datetime('now')
       WHERE id = ?`
    ).run(
      newBalance,
      newEquity,
      newMarginFree,
      newCurrency,
      newLeverage,
      newOpenPos,
      newPending,
      isOpen ? 1 : 0,
      id
    );
  }

  syncAccountDailyTrackingDate(id, newBalance);

  // Reconcile live MT5 positions, pending orders & history deals with trade_executions
  reconcileAccountTradesFromHeartbeat(
    id,
    ownerId,
    String(acc.role),
    body.positions,
    body.orders,
    body.history_deals
  );

  if (ownerId) {
    evaluateMasterBeAndTrailing(ownerId);
    evaluateDailyProfitLimits(ownerId);
    evaluateDailyDrawdownLimits(ownerId);
    evaluateGlobalFallbackBeAndTrailing(ownerId);
    evaluateGlobalPendingOrderExpirations(ownerId);
  }

  if (wasUnsynced || (wasClosed && isOpen)) {
    db.prepare(
      "UPDATE terminal_errors SET resolved = 1, resolved_at = datetime('now') WHERE account_id = ? AND code IN ('MT5_TERMINAL_CLOSED', 'MT5_TERMINAL_TIMEOUT', 'BRIDGE_TOKEN_EXPIRED') AND resolved = 0"
    ).run(id);
    addLog({
      ownerUserId: ownerId,
      level: 'SUCCESS',
      category: 'BRIDGE',
      accountId: id,
      actor: actorLabel,
      message: `Solde & Equity détectés sur ${String(acc.label)} (${String(acc.login)}) : ${newBalance.toFixed(2)} / ${newEquity.toFixed(2)} ${newCurrency}`,
    });
  }

  recordEquitySnapshot(ownerId);
  return {
    balance: newBalance,
    equity: newEquity,
    currency: newCurrency,
    public_ip: validPublicIp ?? String(acc.public_ip || ''),
  };
}

interface EaHudStatus {
  hud_role_label: string;
  hud_account_label: string;
  hud_currency: string;
  hud_sub_text: string;
  hud_sub_state: 'ok' | 'warn' | 'danger';
  hud_token_text: string;
  hud_token_state: 'ok' | 'warn' | 'danger';
  hud_be_enabled: boolean;
  hud_be_triggered: boolean;
  hud_be_text: string;
  hud_be_state: 'off' | 'armed' | 'triggered';
  hud_trail_enabled: boolean;
  hud_trail_triggered: boolean;
  hud_trail_text: string;
  hud_trail_state: 'off' | 'armed' | 'triggered';
  hud_perf_text: string;
  hud_pnl_breakdown: string;
  hud_net_pnl: number;
  hud_daily_text: string;
  hud_daily_pnl: number;
  hud_daily_locked: boolean;
}

function formatShortFrDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
}

function buildEaHudStatus(acc: Record<string, unknown>): EaHudStatus {
  const accId = Number(acc.id);
  const ownerId = Number(acc.owner_user_id || 0);
  const role = String(acc.role) === 'master' ? 'master' : 'client';
  const currency = String(acc.currency || 'USD').toUpperCase();

  // 1. Platform subscription duration
  const ownerUser = ownerId
    ? (db.prepare('SELECT role FROM users WHERE id = ? LIMIT 1').get(ownerId) as { role: string } | undefined)
    : undefined;
  const sub = ownerId ? syncAndGetUserSubscription(ownerId) : null;

  let hudSubText = 'Aucun abonnement';
  let hudSubState: 'ok' | 'warn' | 'danger' = 'danger';
  if (ownerUser?.role === 'super_admin' && !sub) {
    hudSubText = 'Super Admin (Illimité)';
    hudSubState = 'ok';
  } else if (sub) {
    if (sub.subscription_status === 'active') {
      if (sub.expires_at) {
        const expMs = parseSqlUtcMs(sub.expires_at);
        const days = Math.max(0, Math.ceil((expMs - Date.now()) / 86_400_000));
        const dStr = formatShortFrDate(expMs);
        hudSubText = dStr ? `${days}j restants (${dStr})` : `${days}j restants`;
        hudSubState = days <= 3 ? 'warn' : 'ok';
      } else {
        hudSubText = 'Actif (Illimité)';
        hudSubState = 'ok';
      }
    } else if (sub.subscription_status === 'expired') {
      const dStr = sub.expires_at ? formatShortFrDate(parseSqlUtcMs(sub.expires_at)) : '';
      hudSubText = dStr ? `Expiré (${dStr})` : 'Expiré';
      hudSubState = 'danger';
    } else if (sub.subscription_status === 'suspended') {
      hudSubText = 'Suspendu';
      hudSubState = 'danger';
    } else {
      hudSubText = 'En attente validation';
      hudSubState = 'warn';
    }
  }

  // 2. Bridge token validity
  const vMode = String(acc.bridge_token_validity_mode || 'unlimited');
  const expStr = acc.bridge_token_expires_at ? String(acc.bridge_token_expires_at) : '';
  let hudTokenText = 'Illimité';
  let hudTokenState: 'ok' | 'warn' | 'danger' = 'ok';
  if (vMode !== 'unlimited' && expStr) {
    const expMs = parseSqlUtcMs(expStr);
    const diffMs = expMs - Date.now();
    const dStr = formatShortFrDate(expMs);
    if (diffMs <= 0) {
      hudTokenText = dStr ? `Expiré (${dStr})` : 'Expiré';
      hudTokenState = 'danger';
    } else {
      const days = Math.ceil(diffMs / 86_400_000);
      hudTokenText = dStr ? `${days}j (${dStr})` : `${days}j`;
      hudTokenState = days <= 3 ? 'warn' : 'ok';
    }
  }

  // 3. BE & Trailing effective state (ON/OFF + triggered on open trades)
  const openRows = db
    .prepare("SELECT be_applied, trailing_active FROM trade_executions WHERE account_id = ? AND status = 'OPEN'")
    .all(accId) as Array<{ be_applied: number; trailing_active: number }>;
  const beTriggeredCount = openRows.filter((r) => Boolean(r.be_applied)).length;
  const trailTriggeredCount = openRows.filter((r) => Boolean(r.trailing_active)).length;
  const beTriggered = beTriggeredCount > 0;
  const trailTriggered = trailTriggeredCount > 0;

  let beEnabled = false;
  let beText = 'OFF';
  let beState: 'off' | 'armed' | 'triggered' = 'off';
  let trailEnabled = false;
  let trailText = 'OFF';
  let trailState: 'off' | 'armed' | 'triggered' = 'off';

  if (role === 'master') {
    beEnabled = Boolean(acc.master_be_enabled);
    beState = !beEnabled ? 'off' : beTriggered ? 'triggered' : 'armed';
    beText = !beEnabled
      ? 'OFF'
      : beTriggered
        ? `ON · Déclenché (${beTriggeredCount} pos.)`
        : `ON (${Number(acc.master_be_trigger_value ?? 20)}${String(acc.master_be_trigger_mode || 'pips') === 'percent' ? '%' : 'p'}) · Attente`;

    trailEnabled = Boolean(acc.master_trailing_enabled);
    trailState = !trailEnabled ? 'off' : trailTriggered ? 'triggered' : 'armed';
    trailText = !trailEnabled
      ? 'OFF'
      : trailTriggered
        ? `ON · Déclenché (${trailTriggeredCount} pos.)`
        : `ON (min ${Number(acc.master_trailing_activation_value ?? 30)}${String(acc.master_trailing_activation_mode || 'pips') === 'percent' ? '%' : 'p'}) · Attente`;
  } else {
    const masterRows = ownerId
      ? (db
          .prepare(
            "SELECT master_be_enabled, master_trailing_enabled FROM mt5_accounts WHERE owner_user_id = ? AND role = 'master'"
          )
          .all(ownerId) as Array<{ master_be_enabled: number; master_trailing_enabled: number }>)
      : [];
    const masterBeOn = masterRows.some((m) => Boolean(m.master_be_enabled));
    const masterTrailOn = masterRows.some((m) => Boolean(m.master_trailing_enabled));
    const globalCfg = ownerId ? getGlobalProtectionSettings(ownerId) : null;
    const optIn = acc.global_fallback_enabled === undefined ? true : Boolean(acc.global_fallback_enabled);
    const globalBeOn = Boolean(optIn && globalCfg?.global_be_enabled);
    const globalTrailOn = Boolean(optIn && globalCfg?.global_trailing_enabled);
    const fallbackNow =
      ownerId > 0 &&
      getClientTradesNeedingGlobalFallback(ownerId).some((c) => Number(c.trade.account_id) === accId);

    beEnabled = masterBeOn || globalBeOn;
    const beSource =
      fallbackNow && globalBeOn
        ? 'Secours'
        : masterBeOn && globalBeOn
          ? 'Maître/Secours'
          : masterBeOn
            ? 'Maître'
            : 'Secours';
    beState = !beEnabled ? 'off' : beTriggered ? 'triggered' : 'armed';
    beText = !beEnabled
      ? 'OFF'
      : beTriggered
        ? `ON (${beSource}) · Déclenché (${beTriggeredCount} pos.)`
        : `ON (${beSource}) · En attente`;

    trailEnabled = masterTrailOn || globalTrailOn;
    const trailSource =
      fallbackNow && globalTrailOn
        ? 'Secours'
        : masterTrailOn && globalTrailOn
          ? 'Maître/Secours'
          : masterTrailOn
            ? 'Maître'
            : 'Secours';
    trailState = !trailEnabled ? 'off' : trailTriggered ? 'triggered' : 'armed';
    trailText = !trailEnabled
      ? 'OFF'
      : trailTriggered
        ? `ON (${trailSource}) · Déclenché (${trailTriggeredCount} pos.)`
        : `ON (${trailSource}) · En attente`;
  }

  // 4. Platform global trade history: Profit / Perte / Winrate
  const closedRows = db
    .prepare("SELECT profit, commission, swap FROM trade_executions WHERE account_id = ? AND status = 'CLOSED'")
    .all(accId) as Array<{ profit: number; commission: number; swap: number }>;

  let netPnl = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  for (const r of closedRows) {
    const net = Number(r.profit || 0) + Number(r.commission || 0) + Number(r.swap || 0);
    netPnl += net;
    if (net > 0) {
      wins++;
      grossProfit += net;
    } else {
      grossLoss += Math.abs(net);
    }
  }
  const closedCount = closedRows.length;
  const winrate = closedCount > 0 ? (wins / closedCount) * 100 : 0;
  const hudNetPnl = Number(netPnl.toFixed(2));
  const hudPerfText = `Net ${hudNetPnl >= 0 ? '+' : ''}${hudNetPnl.toFixed(2)} ${currency} · WR ${winrate.toFixed(1)}% (${wins}/${closedCount})`;
  const hudPnlBreakdown = `+${grossProfit.toFixed(2)} / -${grossLoss.toFixed(2)} ${currency}`;

  // 5. Daily gain / daily max profit
  const dailyStats = getAccountDailyStats(acc);
  const hasDailyLimit = Boolean(
    acc.daily_profit_limit_enabled && Number(acc.daily_profit_limit_value ?? 0) > 0
  );
  const dailyPnl = Number(dailyStats.dailyPnlToday.toFixed(2));
  const dailySign = dailyPnl >= 0 ? '+' : '';
  let hudDailyText = `${dailySign}${dailyPnl.toFixed(2)} ${currency} · Sans plafond`;
  if (hasDailyLimit) {
    if (dailyStats.targetAmount !== null) {
      hudDailyText = `${dailySign}${dailyPnl.toFixed(2)} / +${dailyStats.targetAmount.toFixed(2)} ${currency}`;
    } else {
      hudDailyText = `${dailySign}${dailyPnl.toFixed(2)} ${currency} / +${Number(acc.daily_profit_limit_value).toFixed(1)}%`;
    }
  }
  const effDd = resolveEffectiveDailyDrawdown(acc);
  const ddLocked = isAccountDailyDrawdownLocked(acc);
  const ddCurPct =
    dailyStats.referenceBalance > 0 && dailyStats.dailyPnlToday < 0
      ? (-dailyStats.dailyPnlToday / dailyStats.referenceBalance) * 100
      : 0;
  if (effDd.enabled && effDd.percent > 0) {
    const srcSuffix =
      effDd.source === 'global_inherited' || effDd.source === 'global_fallback' ? ' (G)' : '';
    hudDailyText += ` | DD -${ddCurPct.toFixed(1)}%/-${effDd.percent.toFixed(1)}%${srcSuffix}`;
  }
  if (dailyStats.isLocked || ddLocked) {
    hudDailyText += ddLocked ? ' [BLOQUÉ DD]' : ' [BLOQUÉ]';
  }

  return {
    hud_role_label: role === 'master' ? 'MAÎTRE' : 'CLIENT',
    hud_account_label: String(acc.label || acc.login || ''),
    hud_currency: currency,
    hud_sub_text: hudSubText,
    hud_sub_state: hudSubState,
    hud_token_text: hudTokenText,
    hud_token_state: hudTokenState,
    hud_be_enabled: beEnabled,
    hud_be_triggered: beTriggered,
    hud_be_text: beText,
    hud_be_state: beState,
    hud_trail_enabled: trailEnabled,
    hud_trail_triggered: trailTriggered,
    hud_trail_text: trailText,
    hud_trail_state: trailState,
    hud_perf_text: hudPerfText,
    hud_pnl_breakdown: hudPnlBreakdown,
    hud_net_pnl: hudNetPnl,
    hud_daily_text: hudDailyText,
    hud_daily_pnl: dailyPnl,
    hud_daily_locked: dailyStats.isLocked,
  };
}

function extractExpressClientPublicIp(req: express.Request): string | null {
  const cfIp = req.headers['cf-connecting-ip'];
  const validCf = normalizePublicIp(Array.isArray(cfIp) ? cfIp[0] : cfIp);
  if (validCf) return validCf;

  const fwd = req.headers['x-forwarded-for'];
  const fwdRaw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (typeof fwdRaw === 'string' && fwdRaw.trim()) {
    const first = fwdRaw.split(',')[0]?.trim();
    const validFwd = normalizePublicIp(first);
    if (validFwd) return validFwd;
  }

  return normalizePublicIp(req.socket?.remoteAddress || req.ip);
}

function computeLocalAccountSyncRoute(
  acc: Record<string, unknown>,
  req: express.Request,
  nextPublicIp?: string | null,
  nextLocalIp?: string | null,
  nextRelayUrl?: string
) {
  const id = Number(acc.id);
  const ownerId = Number(acc.owner_user_id);
  const role = String(acc.role || 'client');
  const effPublicIp = nextPublicIp || String(acc.public_ip || '').trim();
  const effLocalIp = nextLocalIp || String(acc.local_ip || '').trim();
  const effRelayUrl =
    role === 'master'
      ? nextRelayUrl || String(acc.local_relay_url || '').trim()
      : String(acc.local_relay_url || '').trim();

  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1:3000').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const publicServerUrl = `${proto}://${host}`;

  let route = {
    mode: 'WAN' as 'LAN' | 'WAN',
    preferred_url: publicServerUrl,
    fallback_url: publicServerUrl,
    same_public_ip: true,
    same_subnet: true,
  };
  if (role !== 'master' && ownerId) {
    const masterRow = db
      .prepare(
        `SELECT public_ip, local_ip, local_relay_url
         FROM mt5_accounts
         WHERE owner_user_id = ? AND role = 'master'
         ORDER BY mt5_open DESC, id ASC
         LIMIT 1`
      )
      .get(ownerId) as { public_ip?: string; local_ip?: string; local_relay_url?: string } | undefined;
    route = resolveSyncRoute({
      clientPublicIp: effPublicIp,
      masterPublicIp: masterRow?.public_ip,
      clientLocalIp: effLocalIp,
      masterLocalIp: masterRow?.local_ip,
      masterLocalRelayUrl: masterRow?.local_relay_url,
      publicServerUrl,
    });
  }

  const changedLocal = Boolean(nextLocalIp && nextLocalIp !== String(acc.local_ip || '').trim());
  const changedRelay = Boolean(role === 'master' && nextRelayUrl && nextRelayUrl !== String(acc.local_relay_url || '').trim());
  const changedRoute = route.mode !== String(acc.sync_route || 'WAN');
  if (changedLocal || changedRelay || changedRoute) {
    db.prepare(
      'UPDATE mt5_accounts SET local_ip = ?, local_relay_url = ?, sync_route = ? WHERE id = ?'
    ).run(effLocalIp, effRelayUrl, route.mode, id);
  }
  return { route, effLocalIp };
}

function buildLocalTokenValidity(acc: Record<string, unknown>) {
  const rawMode = String(acc.bridge_token_validity_mode || 'unlimited');
  const mode = rawMode === 'days' || rawMode === 'until_date' ? rawMode : 'unlimited';
  const expiresAt = mode === 'unlimited' ? '' : String(acc.bridge_token_expires_at || '').trim();
  return {
    bridge_token_validity_mode: mode,
    bridge_token_expires_at: expiresAt,
  };
}

function normalizeBridgeLoginDigits(raw: unknown): string {
  const digits = String(raw ?? '').trim().replace(/\s+/g, '');
  return /^\d{3,20}$/.test(digits) ? digits : '';
}

function checkBridgeExpectedLogin(providedLogin: unknown, accountLogin: unknown): boolean {
  if (String(providedLogin ?? '').trim() === '') return true;
  const provided = normalizeBridgeLoginDigits(providedLogin);
  const expected = normalizeBridgeLoginDigits(accountLogin);
  if (!provided || !expected) return false;
  return provided === expected;
}

app.post('/api/bridge/heartbeat', requireBridgeAuth, (req: BridgeRequest, res) => {
  const acc = req.bridgeAccount!;
  if (!checkBridgeExpectedLogin(req.body?.login, acc.login)) {
    res.status(403).json({
      error: `Login MT5 incorrect (${String(req.body?.login || '').trim()}) : cet EA est configuré pour le compte #${String(acc.login)}.`,
      code: 'LOGIN_MISMATCH',
    });
    return;
  }
  const ownerId = Number(acc.owner_user_id);
  const requestIp = extractExpressClientPublicIp(req);
  const reqLocalIp = normalizeLocalIp(req.body?.local_ip);
  const reqRelayUrl = normalizeRelayUrl(req.body?.local_relay_url);
  const bodyWithIp = {
    ...(req.body ?? {}),
    public_ip: requestIp ?? req.body?.public_ip,
  };
  const result = processEaHeartbeat(acc, bodyWithIp, 'EA MQL5');
  const { route, effLocalIp } = computeLocalAccountSyncRoute(
    acc,
    req,
    requestIp,
    reqLocalIp,
    reqRelayUrl
  );
  const freshAcc =
    (db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(Number(acc.id)) as
      | Record<string, unknown>
      | undefined) || acc;
  const eaHud = buildEaHudStatus(freshAcc);

  recordBridgeDiagnostic({
    owner_user_id: ownerId,
    method: 'POST',
    path: '/api/bridge/heartbeat',
    status: 200,
    accountLabel: String(acc.label),
    login: String(acc.login),
    tokenPrefix: String(acc.bridge_token_prefix),
    detail: `Sync OK (${route.mode}) · Solde ${result.balance.toFixed(2)} / Equity ${result.equity.toFixed(2)} ${result.currency}`,
  });
  broadcastSnapshot(ownerId);
  res.json({
    ok: true,
    serverTime: new Date().toISOString(),
    ...result,
    local_ip: effLocalIp,
    sync_route: route,
    ...buildLocalTokenValidity(freshAcc),
    ea_hud: eaHud,
  });
});

app.post(
  '/api/bridge/test-heartbeat',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const { account_id, ...telemetry } = req.body ?? {};
    const acc = db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ? AND owner_user_id = ?')
      .get(Number(account_id), ownerId) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Compte MT5 introuvable.' });
      return;
    }
    const result = processEaHeartbeat(acc, telemetry, `Test Heartbeat (${req.user?.name})`);
    recordBridgeDiagnostic({
      owner_user_id: ownerId,
      method: 'POST',
      path: '/api/bridge/test-heartbeat',
      status: 200,
      accountLabel: String(acc.label),
      login: String(acc.login),
      tokenPrefix: String(acc.bridge_token_prefix),
      detail: `Test manuel OK · Solde ${result.balance.toFixed(2)} / Equity ${result.equity.toFixed(2)} ${result.currency}`,
    });
    broadcastSnapshot(ownerId);
    res.json({ ok: true, ...result });
  }
);

app.get('/api/bridge/commands', requireBridgeAuth, (req: BridgeRequest, res) => {
  const acc = req.bridgeAccount!;
  if (!checkBridgeExpectedLogin(req.query.login, acc.login)) {
    res.status(403).json({
      error: `Login MT5 incorrect (${String(req.query.login || '').trim()}) : cet EA est configuré pour le compte #${String(acc.login)}.`,
      code: 'LOGIN_MISMATCH',
    });
    return;
  }
  const id = Number(acc.id);
  const ownerId = Number(acc.owner_user_id);
  const requestIp = extractExpressClientPublicIp(req);
  if (requestIp && requestIp !== String(acc.public_ip || '').trim()) {
    db.prepare('UPDATE mt5_accounts SET public_ip = ?, public_ip_updated_at = ? WHERE id = ?').run(
      requestIp,
      new Date().toISOString(),
      id
    );
  }
  const commands = db
    .prepare("SELECT * FROM bridge_commands WHERE account_id = ? AND status = 'QUEUED' ORDER BY id ASC LIMIT 20")
    .all(id) as Record<string, unknown>[];

  if (commands.length > 0) {
    const ids = commands.map((c) => Number(c.id));
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`UPDATE bridge_commands SET status = 'DELIVERED' WHERE id IN (${placeholders})`).run(...ids);
  }

  recordBridgeDiagnostic({
    owner_user_id: ownerId,
    method: 'GET',
    path: '/api/bridge/commands',
    status: 200,
    accountLabel: String(acc.label),
    login: String(acc.login),
    tokenPrefix: String(acc.bridge_token_prefix),
    detail: commands.length > 0 ? `${commands.length} commande(s) livrée(s) au terminal MT5` : '0 commande en attente',
  });
  if (commands.length > 0) {
    broadcastSnapshot(ownerId);
  }

  const { route } = computeLocalAccountSyncRoute(acc, req, requestIp, null, '');
  res.json({
    ok: true,
    ...buildLocalTokenValidity(acc),
    sync_route: route,
    commands: commands.map((c) => ({
      id: c.id,
      action: c.action,
      payload: JSON.parse(String(c.payload)),
    })),
    ea_hud: buildEaHudStatus(acc),
  });
});

function processEaReport(
  acc: Record<string, unknown>,
  body: Record<string, unknown>,
  sourceLabel = 'EA MQL5'
) {
  const id = Number(acc.id);
  const ownerId = Number(acc.owner_user_id);
  const {
    command_id,
    signal_id,
    trade_execution_id,
    tp_index,
    status = 'EXECUTED',
    ticket,
    error_code,
    error_message,
  } = body;
  const isFailed = status === 'FAILED';
  const errSummary = String(error_message || error_code || 'Erreur exécution MT5').slice(0, 240);

  let cmdAction = '';
  let resolvedSignalId = signal_id ? Number(signal_id) : 0;
  let resolvedTradeId = trade_execution_id ? Number(trade_execution_id) : 0;

  if (command_id) {
    const existingCmd = db
      .prepare('SELECT action, signal_id, payload FROM bridge_commands WHERE id = ? AND account_id = ?')
      .get(Number(command_id), id) as { action?: string; signal_id?: number; payload?: string } | undefined;
    cmdAction = String(existingCmd?.action || '');
    if (!resolvedSignalId && existingCmd?.signal_id) {
      resolvedSignalId = Number(existingCmd.signal_id);
    }
    if (!resolvedTradeId && existingCmd?.payload) {
      try {
        const p = JSON.parse(existingCmd.payload) as { tradeExecutionId?: number };
        if (p.tradeExecutionId) resolvedTradeId = Number(p.tradeExecutionId);
      } catch {
        // ignore
      }
    }
    db.prepare('UPDATE bridge_commands SET status = ? WHERE id = ? AND account_id = ?').run(
      isFailed ? 'FAILED' : 'EXECUTED',
      Number(command_id),
      id
    );
  }

  const updateTargetTrade = (sqlSet: string, paramsPrefix: unknown[]) => {
    if (resolvedTradeId > 0) {
      db.prepare(`UPDATE trade_executions SET ${sqlSet} WHERE id = ? AND account_id = ?`).run(
        ...paramsPrefix,
        resolvedTradeId,
        id
      );
    } else if (resolvedSignalId > 0 && tp_index && Number(tp_index) > 0) {
      db.prepare(`UPDATE trade_executions SET ${sqlSet} WHERE signal_id = ? AND account_id = ? AND tp_index = ?`).run(
        ...paramsPrefix,
        resolvedSignalId,
        id,
        Number(tp_index)
      );
    } else if (resolvedSignalId > 0) {
      db.prepare(`UPDATE trade_executions SET ${sqlSet} WHERE signal_id = ? AND account_id = ?`).run(
        ...paramsPrefix,
        resolvedSignalId,
        id
      );
    }
  };

  if (!isFailed) {
    const cleanTicket = ticket && String(ticket).trim() ? normalizeMt5Ticket(ticket) : '';
    if (cmdAction === 'CLOSE' || cmdAction === 'CANCEL') {
      const closedStatus = cmdAction === 'CANCEL' ? 'CANCELLED' : 'CLOSED';
      updateTargetTrade(
        "status = ?, pending_action = '', last_error = '', closed_at = datetime('now')",
        [closedStatus]
      );
    } else if (cleanTicket) {
      updateTargetTrade("ticket = ?, execution_verified = 1, pending_action = '', last_error = ''", [cleanTicket]);
      if (acc.role === 'master' && resolvedSignalId > 0) {
        db.prepare(
          "UPDATE signals SET master_ticket = COALESCE(NULLIF(master_ticket, ''), ?) WHERE id = ? AND owner_user_id = ?"
        ).run(cleanTicket, resolvedSignalId, ownerId);
      }
    } else {
      updateTargetTrade("execution_verified = 1, pending_action = '', last_error = ''", []);
    }
    recalculateAccountCounts(id);
    if (resolvedSignalId > 0) {
      syncParentSignalsStatus([resolvedSignalId], ownerId);
    }
  } else {
    if (cmdAction === 'OPEN' || !cmdAction) {
      updateTargetTrade(
        "status = 'REJECTED', pending_action = '', execution_verified = 0, last_error = ?, closed_at = datetime('now')",
        [errSummary]
      );
    } else {
      updateTargetTrade('last_error = ?', [errSummary]);
    }
    recalculateAccountCounts(id);
    if (resolvedSignalId > 0) {
      syncParentSignalsStatus([resolvedSignalId], ownerId);
    }
  }

  if (isFailed) {
    addTerminalError({
      ownerUserId: ownerId,
      accountId: id,
      signalId: resolvedSignalId || null,
      code: String(error_code || 'EA_EXECUTION_FAILED'),
      severity: 'critical',
      message: String(error_message || `Erreur d'exécution EA MQL5 sur ${String(acc.label)}`),
    });
    addLog({
      ownerUserId: ownerId,
      level: 'ERROR',
      category: 'BRIDGE',
      accountId: id,
      signalId: resolvedSignalId || null,
      actor: sourceLabel,
      message: `Échec exécution MT5 sur ${String(acc.label)} : ${errSummary}`,
    });
  } else {
    addLog({
      ownerUserId: ownerId,
      level: 'SUCCESS',
      category: 'BRIDGE',
      accountId: id,
      signalId: resolvedSignalId || null,
      actor: sourceLabel,
      message: `Confirmation d'exécution EA MQL5 sur ${String(acc.label)} (${cmdAction || 'EXEC'} · Ticket ${String(ticket || 'N/A')})`,
    });
  }

  recordBridgeDiagnostic({
    owner_user_id: ownerId,
    method: 'POST',
    path: '/api/bridge/report',
    status: 200,
    accountLabel: String(acc.label),
    login: String(acc.login),
    tokenPrefix: String(acc.bridge_token_prefix),
    detail: isFailed
      ? `Échec commande #${command_id ?? '?'} (${error_code ?? ''}) : ${error_message ?? ''}`
      : `Exécution confirmée #${command_id ?? '?'} (${cmdAction || 'OK'} · Ticket ${ticket ?? 'N/A'})`,
  });
}

function processMasterSignal(
  acc: Record<string, unknown>,
  body: Record<string, unknown>,
  sourceLabel = 'EA MQL5 Maître'
): { status: number; payload: Record<string, unknown> } {
  if (acc.role !== 'master') {
    return { status: 403, payload: { error: 'Seul un terminal Maître peut diffuser des ordres MAM.' } };
  }

  const ownerId = Number(acc.owner_user_id);
  const masterId = Number(acc.id);
  const {
    action = 'OPEN',
    master_ticket,
    order_ticket,
    symbol,
    order_type = 'BUY',
    lot = 0.1,
    entry_price,
    sl = null,
    tp1 = null,
    profit = null,
    comment = 'MT5 Master',
  } = body;

  const cleanSymbol = String(symbol || 'EURUSD').toUpperCase();
  const commentStr = String(comment || '');

  // Ignore duplicate OPEN events for Web-originated AM# signals (MODIFY/CLOSE/CANCEL/TRIGGER are always processed!)
  if (action === 'OPEN' && commentStr.startsWith('AM#')) {
    return { status: 200, payload: { ok: true, ignored: 'web_originated' } };
  }

  if (action === 'MODIFY') {
    const matched = findMasterSignalForEvent(ownerId, masterId, master_ticket, order_ticket, commentStr);
    if (!matched) {
      return { status: 404, payload: { error: 'Signal maître associé introuvable.' } };
    }
    const { sig, masterTrade } = matched;
    const baseEntry = masterTrade ? Number(masterTrade.entry_price) : Number(sig.entry_price);
    const nextEntry = entry_price && Number(entry_price) > 0 ? Number(entry_price) : baseEntry;
    const nextSl = sl !== undefined && sl !== null && Number(sl) > 0 ? Number(sl) : null;
    const nextTp = tp1 !== undefined && tp1 !== null && Number(tp1) > 0 ? Number(tp1) : null;

    if (masterTrade) {
      const mSl = masterTrade.sl !== null ? Number(masterTrade.sl) : null;
      const mTp = masterTrade.tp1 !== null ? Number(masterTrade.tp1) : null;
      const mEntry = Number(masterTrade.entry_price);
      if (!approxDiffers(nextEntry, mEntry) && !approxDiffers(nextSl, mSl) && !approxDiffers(nextTp, mTp)) {
        return { status: 200, payload: { ok: true, signalId: sig.id, unchanged: true } };
      }
    }

    propagateMasterModifyToClients({
      ownerId,
      masterAccountId: masterId,
      sig,
      masterTrade,
      nextEntry,
      nextSl,
      nextTp,
      sourceLabel,
    });

    recordBridgeDiagnostic({
      owner_user_id: ownerId,
      method: 'POST',
      path: '/api/bridge/master-signal',
      status: 200,
      accountLabel: String(acc.label),
      login: String(acc.login),
      tokenPrefix: String(acc.bridge_token_prefix),
      detail: `MODIFY ${String(master_ticket || sig.id)} (${cleanSymbol}) propagé`,
    });
    return { status: 200, payload: { ok: true, signalId: sig.id } };
  }

  if (action === 'CLOSE' || action === 'CANCEL') {
    const matched = findMasterSignalForEvent(ownerId, masterId, master_ticket, order_ticket, commentStr);
    if (!matched) {
      return { status: 404, payload: { error: 'Signal maître associé introuvable.' } };
    }
    const { sig, masterTrade } = matched;
    const sigId = Number(sig.id);

    if (action === 'CLOSE' && profit !== null && Number.isFinite(Number(profit))) {
      if (masterTrade) {
        db.prepare(
          'UPDATE trade_executions SET profit = ?, current_price = COALESCE(?, current_price) WHERE id = ?'
        ).run(Number(profit), entry_price ? Number(entry_price) : null, masterTrade.id);
      } else {
        db.prepare(
          'UPDATE trade_executions SET profit = ?, current_price = COALESCE(?, current_price) WHERE signal_id = ? AND account_id = ?'
        ).run(Number(profit), entry_price ? Number(entry_price) : null, sigId, masterId);
      }
    }

    const masterLegsCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM trade_executions WHERE signal_id = ? AND account_id = ? AND status IN ('OPEN', 'PENDING')"
        )
        .get(sigId, masterId) as { c: number }
    ).c;

    closeSignalExecutions(sigId, sourceLabel, {
      masterAlreadyClosed: true,
      targetTpIndex: masterLegsCount > 1 && masterTrade ? Number(masterTrade.tp_index || 1) : null,
    });

    recordBridgeDiagnostic({
      owner_user_id: ownerId,
      method: 'POST',
      path: '/api/bridge/master-signal',
      status: 200,
      accountLabel: String(acc.label),
      login: String(acc.login),
      tokenPrefix: String(acc.bridge_token_prefix),
      detail: `${action} ${String(master_ticket || sigId)} (${cleanSymbol}) propagé`,
    });
    return { status: 200, payload: { ok: true, signalId: sigId, closed: true } };
  }

  // Pending order on MT5 Master triggered into an open position (either MT5-originated or Web AM# pending)
  if (action === 'TRIGGER' || (order_ticket && master_ticket)) {
    const matched = findMasterSignalForEvent(ownerId, masterId, order_ticket, master_ticket, commentStr);
    if (matched) {
      const { sig, masterTrade } = matched;
      const sigId = Number(sig.id);
      const normPosTicket = normalizeMt5Ticket(master_ticket) || String(sig.master_ticket || '');
      const triggeredEntry = Number(entry_price) || Number(sig.entry_price);
      const marketOrderType =
        String(order_type) === 'SELL' || String(sig.order_type).startsWith('SELL') ? 'SELL' : 'BUY';

      db.prepare(
        "UPDATE signals SET master_ticket = COALESCE(NULLIF(?, ''), master_ticket), order_type = ?, entry_price = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(normPosTicket, marketOrderType, triggeredEntry, sigId);

      if (masterTrade) {
        db.prepare(
          `UPDATE trade_executions
           SET status = 'OPEN', execution_verified = 1, pending_action = '',
               ticket = COALESCE(NULLIF(?, ''), ticket),
               order_type = ?, entry_price = ?
           WHERE id = ?`
        ).run(normPosTicket, marketOrderType, triggeredEntry, masterTrade.id);
      } else {
        db.prepare(
          `UPDATE trade_executions
           SET status = 'OPEN', execution_verified = 1, pending_action = '',
               ticket = COALESCE(NULLIF(?, ''), ticket),
               order_type = ?, entry_price = ?
           WHERE signal_id = ? AND account_id = ? AND status = 'PENDING'`
        ).run(normPosTicket, marketOrderType, triggeredEntry, sigId, masterId);
      }

      recalculateAccountCounts(masterId);
      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'COPY_ENGINE',
        accountId: masterId,
        signalId: sigId,
        actor: sourceLabel,
        message: `Ordre en attente Maître ${String(order_ticket || '')} déclenché en position ${normPosTicket} (${cleanSymbol})`,
      });
      return { status: 200, payload: { ok: true, signalId: sigId, triggered: true } };
    }
    if (action === 'TRIGGER') {
      return { status: 200, payload: { ok: true, ignored: 'trigger_untracked' } };
    }
  }

  if (master_ticket) {
    const normTicket = normalizeMt5Ticket(master_ticket);
    const existingSig = db
      .prepare('SELECT id FROM signals WHERE master_ticket IN (?, ?) AND owner_user_id = ? LIMIT 1')
      .get(normTicket, String(master_ticket), ownerId);
    if (existingSig) {
      return { status: 200, payload: { ok: true, duplicate: true } };
    }
    const existingMasterTr = db
      .prepare('SELECT id FROM trade_executions WHERE account_id = ? AND ticket IN (?, ?) LIMIT 1')
      .get(masterId, normTicket, String(master_ticket));
    if (existingMasterTr) {
      return { status: 200, payload: { ok: true, duplicate: true } };
    }
  }

  syncAccountDailyTrackingDate(masterId, Number(acc.balance || 0));
  const freshMasterRow =
    (db.prepare('SELECT * FROM mt5_accounts WHERE id = ?').get(masterId) as Record<string, unknown> | undefined) ||
    acc;
  if (isAccountDailyTradingBlocked(freshMasterRow)) {
    addLog({
      ownerUserId: ownerId,
      level: 'WARN',
      category: 'COPY_ENGINE',
      accountId: masterId,
      actor: sourceLabel,
      message: `Signal MT5 Maître (${cleanSymbol} ${String(order_type)}) non répliqué : profit max journalier atteint sur ${String(freshMasterRow.label)} jusqu’à minuit UTC`,
    });
    return {
      status: 200,
      payload: {
        ok: false,
        blockedByDailyProfitLimit: true,
        error: 'Profit max journalier atteint sur le compte Maître.',
      },
    };
  }

  const orderType = String(order_type) as OrderType;
  const entry = Number(entry_price) || getLivePrice(cleanSymbol, orderType, ownerId);
  const normMasterTicket = master_ticket ? normalizeMt5Ticket(master_ticket) : null;

  // STRICT TENANT ISOLATION + SELECTED SUB-ACCOUNTS ONLY (copy_enabled = 1 AND direct_copy_selected = 1)
  const selectedClients = (
    db
      .prepare(
        "SELECT id FROM mt5_accounts WHERE role = 'client' AND copy_enabled = 1 AND direct_copy_selected = 1 AND owner_user_id = ?"
      )
      .all(ownerId) as { id: number }[]
  ).map((r) => r.id);

  const info = db
    .prepare(
      `INSERT INTO signals (owner_user_id, master_account_id, master_ticket, symbol, order_type, lot, entry_price, sl, tp1, comment, status, target_account_ids, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
    )
    .run(
      ownerId,
      masterId,
      normMasterTicket,
      cleanSymbol,
      orderType,
      Number(lot),
      entry,
      sl && Number(sl) > 0 ? Number(sl) : null,
      tp1 && Number(tp1) > 0 ? Number(tp1) : null,
      commentStr || 'MT5 Master',
      JSON.stringify(selectedClients),
      ownerId
    );

  const signalId = Number(info.lastInsertRowid);
  const dispatch = dispatchSignalToTargets(signalId, selectedClients, sourceLabel, 'MT5_MASTER_EA');

  recordBridgeDiagnostic({
    owner_user_id: ownerId,
    method: 'POST',
    path: '/api/bridge/master-signal',
    status: 201,
    accountLabel: String(acc.label),
    login: String(acc.login),
    tokenPrefix: String(acc.bridge_token_prefix),
    detail: `OPEN ${orderType} ${lot} ${cleanSymbol} répliqué sur ${dispatch.executedCount}/${selectedClients.length} sous-compte(s) sélectionné(s)`,
  });

  return { status: 201, payload: { signalId, dispatch } };
}

app.post('/api/bridge/report', requireBridgeAuth, (req: BridgeRequest, res) => {
  const acc = req.bridgeAccount!;
  if (!checkBridgeExpectedLogin(req.body?.login, acc.login)) {
    res.status(403).json({
      error: `Login MT5 incorrect (${String(req.body?.login || '').trim()}) : cet EA est configuré pour le compte #${String(acc.login)}.`,
      code: 'LOGIN_MISMATCH',
    });
    return;
  }
  processEaReport(acc, (req.body ?? {}) as Record<string, unknown>, 'EA MQL5');
  broadcastSnapshot(Number(acc.owner_user_id));
  res.json({ ok: true });
});

app.post('/api/bridge/master-signal', requireBridgeAuth, (req: BridgeRequest, res) => {
  const acc = req.bridgeAccount!;
  const result = processMasterSignal(acc, (req.body ?? {}) as Record<string, unknown>, 'EA MQL5 Maître');
  broadcastSnapshot(Number(acc.owner_user_id));
  res.status(result.status).json(result.payload);
});

app.get(
  '/api/bridge/local-relay-script',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req, res) => {
    const requestedOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
    const safeOrigin =
      requestedOrigin.startsWith('https://') || requestedOrigin.startsWith('http://')
        ? requestedOrigin
        : `${req.protocol}://${req.get('host')}`;
    const scripts = generateLocalRelayScripts(safeOrigin);
    res.json({
      ...scripts,
      windowsStartBat: generateWindowsLocalStartBat(),
    });
  }
);

app.post(
  '/api/bridge/relay-sync',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const { events = [], pollTokens = [] } = (req.body ?? {}) as {
      events?: Array<{ method?: string; path?: string; token?: string; body?: Record<string, unknown> }>;
      pollTokens?: string[];
    };

    const rawTokensToPoll = new Set<string>();
    let mutated = false;

    if (Array.isArray(events)) {
      for (const ev of events.slice(0, 100)) {
        const rawTok = typeof ev.token === 'string' ? ev.token.trim() : '';
        const routePath = typeof ev.path === 'string' ? ev.path : '';
        if (!rawTok) {
          recordBridgeDiagnostic({
            owner_user_id: ownerId,
            method: ev.method || 'POST',
            path: `${routePath} (Relais)`,
            status: 401,
            accountLabel: null,
            login: null,
            tokenPrefix: null,
            detail: 'Jeton X-Bridge-Token manquant dans le relais local',
          });
          mutated = true;
          continue;
        }

        const acc = db
          .prepare('SELECT * FROM mt5_accounts WHERE bridge_token_hash = ? AND owner_user_id = ? LIMIT 1')
          .get(hashBridgeToken(rawTok), ownerId) as Record<string, unknown> | undefined;
        if (!acc) {
          recordBridgeDiagnostic({
            owner_user_id: ownerId,
            method: ev.method || 'POST',
            path: `${routePath} (Relais)`,
            status: 403,
            accountLabel: null,
            login: ev.body?.login ? String(ev.body.login) : null,
            tokenPrefix: `${rawTok.slice(0, 12)}••••`,
            detail: 'Jeton Bridge invalide ou n’appartenant pas à votre espace abonné',
          });
          mutated = true;
          continue;
        }

        if (isBridgeTokenExpired(acc)) {
          handleExpiredBridgeToken(acc, `${routePath} (Relais)`);
          mutated = true;
          continue;
        }

        rawTokensToPoll.add(rawTok);

        if (routePath === '/api/bridge/heartbeat') {
          const hb = processEaHeartbeat(acc, (ev.body ?? {}) as Record<string, unknown>, 'EA MQL5 (Relais PC)');
          recordBridgeDiagnostic({
            owner_user_id: ownerId,
            method: 'POST',
            path: '/api/bridge/heartbeat (Relais)',
            status: 200,
            accountLabel: String(acc.label),
            login: String(acc.login),
            tokenPrefix: String(acc.bridge_token_prefix),
            detail: `Relais OK · Solde ${hb.balance.toFixed(2)} / Equity ${hb.equity.toFixed(2)} ${hb.currency}`,
          });
          mutated = true;
        } else if (routePath === '/api/bridge/report') {
          processEaReport(acc, (ev.body ?? {}) as Record<string, unknown>, 'EA MQL5 (Relais PC)');
          mutated = true;
        } else if (routePath === '/api/bridge/master-signal') {
          processMasterSignal(acc, (ev.body ?? {}) as Record<string, unknown>, 'EA Maître (Relais PC)');
          mutated = true;
        }
      }
    }

    if (Array.isArray(pollTokens)) {
      for (const tok of pollTokens.slice(0, 50)) {
        if (typeof tok === 'string' && tok.trim()) {
          rawTokensToPoll.add(tok.trim());
        }
      }
    }

    const commandsToDispatch: Array<{
      token: string;
      commands: Array<{ id: unknown; action: unknown; payload: unknown }>;
    }> = [];
    const hudByToken: Array<{ token: string; ea_hud: EaHudStatus }> = [];

    for (const rawTok of rawTokensToPoll) {
      const acc = db
        .prepare('SELECT * FROM mt5_accounts WHERE bridge_token_hash = ? AND owner_user_id = ? LIMIT 1')
        .get(hashBridgeToken(rawTok), ownerId) as Record<string, unknown> | undefined;
      if (!acc) continue;
      if (isBridgeTokenExpired(acc)) {
        handleExpiredBridgeToken(acc, '/api/bridge/commands (Relais)');
        mutated = true;
        continue;
      }

      hudByToken.push({ token: rawTok, ea_hud: buildEaHudStatus(acc) });

      const accId = Number(acc.id);
      const queued = db
        .prepare("SELECT * FROM bridge_commands WHERE account_id = ? AND status = 'QUEUED' ORDER BY id ASC LIMIT 20")
        .all(accId) as Record<string, unknown>[];

      if (queued.length > 0) {
        const ids = queued.map((c) => Number(c.id));
        const placeholders = ids.map(() => '?').join(',');
        db.prepare(`UPDATE bridge_commands SET status = 'DELIVERED' WHERE id IN (${placeholders})`).run(...ids);
        commandsToDispatch.push({
          token: rawTok,
          commands: queued.map((c) => ({
            id: c.id,
            action: c.action,
            payload: JSON.parse(String(c.payload)),
          })),
        });
        recordBridgeDiagnostic({
          owner_user_id: ownerId,
          method: 'GET',
          path: '/api/bridge/commands (Relais)',
          status: 200,
          accountLabel: String(acc.label),
          login: String(acc.login),
          tokenPrefix: String(acc.bridge_token_prefix),
          detail: `${queued.length} commande(s) poussée(s) vers le relais local PC`,
        });
        mutated = true;
      }
    }

    if (mutated) {
      broadcastSnapshot(ownerId);
    }
    res.json({ ok: true, commandsToDispatch, hudByToken });
  }
);

app.post('/api/admin/seed-demo', requireAuth, requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const ownerId = req.user!.id;
  const seeded = seedDemoEnvironment(req.user?.name || 'Super Admin', ownerId);
  broadcastSnapshot(ownerId);
  res.json({ seeded });
});

// ================= TELEGRAM SIGNAL TRACKING & GEMINI AI PARSER =================
function resolveTelegramTargetsForOwner(ownerId: number, channelTargetIds: number[]): number[] {
  const ownedClients = db
    .prepare(
      "SELECT id, copy_enabled, direct_copy_selected, telegram_enabled FROM mt5_accounts WHERE role = 'client' AND owner_user_id = ?"
    )
    .all(ownerId) as Array<{
    id: number;
    copy_enabled: number;
    direct_copy_selected: number;
    telegram_enabled: number;
  }>;
  const eligibleClients = ownedClients.filter((c) => Boolean(c.telegram_enabled));
  const eligibleSet = new Set(eligibleClients.map((c) => c.id));

  const explicit = channelTargetIds.filter((id) => eligibleSet.has(id));
  if (explicit.length > 0) return explicit;

  const selected = eligibleClients
    .filter((c) => c.copy_enabled && c.direct_copy_selected)
    .map((c) => c.id);
  if (selected.length > 0) return selected;

  return eligibleClients.filter((c) => c.copy_enabled).map((c) => c.id);
}

function resolveTelegramChannelExecutionParams(params: {
  ownerId: number;
  channel: Record<string, unknown> | null;
  overrideLot?: number;
  overrideTpMode?: TpMode;
  overrideMaxTpCount?: number | null;
  forceExecutionMode?: 'auto' | 'manual';
}) {
  const settings = getTelegramSettings(params.ownerId);
  const chExecMode = String(params.channel?.execution_mode || 'inherit');
  const resolvedExecutionMode: 'auto' | 'manual' =
    params.forceExecutionMode ||
    (chExecMode === 'auto' || chExecMode === 'manual' ? chExecMode : settings.global_execution_mode);

  const chTpMode = String(params.channel?.tp_mode || 'inherit');
  const resolvedTpMode: TpMode =
    params.overrideTpMode ||
    (chTpMode === 'split_lot' || chTpMode === 'full_lot' || chTpMode === 'partial_close'
      ? chTpMode
      : settings.default_tp_mode);

  const chLot =
    params.channel?.master_lot !== null && params.channel?.master_lot !== undefined
      ? Number(params.channel.master_lot)
      : null;
  const resolvedMasterLot = Math.max(
    0.01,
    Number(params.overrideLot || chLot || settings.default_lot || 0.1)
  );
  const resolvedAutoTpRrRatio = settings.auto_tp_rr_ratio ?? 2.0;

  const chMaxTp =
    params.channel?.max_tp_count !== null &&
    params.channel?.max_tp_count !== undefined &&
    params.channel?.max_tp_count !== ''
      ? Number(params.channel.max_tp_count)
      : null;
  const rawMaxTp =
    params.overrideMaxTpCount !== undefined && params.overrideMaxTpCount !== null
      ? params.overrideMaxTpCount
      : chMaxTp !== null && Number.isFinite(chMaxTp)
        ? chMaxTp
        : settings.max_tp_count ?? 0;
  const resolvedMaxTpCount =
    Number.isFinite(Number(rawMaxTp)) && Number(rawMaxTp) > 0
      ? Math.min(20, Math.floor(Number(rawMaxTp)))
      : 0;

  return {
    settings,
    resolvedExecutionMode,
    resolvedTpMode,
    resolvedMasterLot,
    resolvedAutoTpRrRatio,
    resolvedMaxTpCount,
  };
}

function upsertLearnedTelegramFormat(params: {
  ownerId: number;
  rawText: string;
  parsed: TelegramParsedSignal;
  sourceType?: TelegramFormatSourceType;
  extraHints?: Partial<SignalFormatRules>;
  decisionNote?: string;
  forceSave?: boolean;
}): { learnedFormatId: number | null; formatSaved: boolean } {
  const {
    ownerId,
    rawText,
    parsed,
    sourceType = 'auto_agent',
    extraHints,
    decisionNote,
    forceSave = false,
  } = params;
  if (!parsed.is_valid_signal || parsed.should_save_signal === false || !parsed.symbol || !parsed.action) {
    return { learnedFormatId: null, formatSaved: false };
  }
  if (!forceSave && parsed.should_learn_format === false) {
    return { learnedFormatId: null, formatSaved: false };
  }
  const { signature, templatePreview: rawTemplatePreview } = computeSignalStructuralSignature(rawText);
  if (!signature || !rawTemplatePreview) {
    return { learnedFormatId: null, formatSaved: false };
  }

  const derivedRules = deriveFormatRulesFromParsed(parsed, extraHints);
  const existingFormat = db
    .prepare('SELECT id, extraction_rules_json FROM telegram_signal_formats WHERE signature = ? LIMIT 1')
    .get(signature) as { id: number; extraction_rules_json?: string } | undefined;

  let mergedRules: SignalFormatRules = derivedRules;
  if (existingFormat?.extraction_rules_json) {
    try {
      const prev = JSON.parse(String(existingFormat.extraction_rules_json)) as Partial<SignalFormatRules>;
      mergedRules = {
        ...prev,
        ...derivedRules,
        buy_keywords: Array.from(
          new Set([...(prev.buy_keywords || []), ...(derivedRules.buy_keywords || [])])
        ).slice(0, 10),
        sell_keywords: Array.from(
          new Set([...(prev.sell_keywords || []), ...(derivedRules.sell_keywords || [])])
        ).slice(0, 10),
        sl_labels: Array.from(
          new Set([...(prev.sl_labels || []), ...(derivedRules.sl_labels || [])])
        ).slice(0, 10),
        tp_labels: Array.from(
          new Set([...(prev.tp_labels || []), ...(derivedRules.tp_labels || [])])
        ).slice(0, 10),
        entry_labels: Array.from(
          new Set([...(prev.entry_labels || []), ...(derivedRules.entry_labels || [])])
        ).slice(0, 10),
      };
    } catch {
      mergedRules = derivedRules;
    }
  }

  const ipdaCompact =
    parsed.ipda && parsed.ipda.is_valid_ipda_signal
      ? parsed.ipda
      : buildCompactIpdaPayload({
          rawText,
          isValidSignal: true,
          symbol: parsed.symbol,
          action: parsed.action,
          entryMin: parsed.entry_min,
          entryMax: parsed.entry_max,
          sl: parsed.sl,
          tpTargets: parsed.tp_targets || [parsed.tp1, parsed.tp2, parsed.tp3].filter((x): x is number => typeof x === 'number'),
        });
  const compactTemplatePreview = buildCompactIpdaTemplatePreview(ipdaCompact);
  const templatePreview =
    ipdaCompact.is_valid_ipda_signal && compactTemplatePreview
      ? compactTemplatePreview.slice(0, 400)
      : rawTemplatePreview;

  mergedRules.ipda_compact = ipdaCompact;
  const rulesJson = JSON.stringify(mergedRules);
  // Store strictly compact, noise-free IPDA JSON in sample_raw to cut DB size & speed up parsing
  const sampleRaw = formatCompactIpdaJson(ipdaCompact).slice(0, 600);
  const hasZoneInt = mergedRules.has_zone ? 1 : 0;
  const tpCount = mergedRules.tp_count;
  const finalDecisionNote = String(
    decisionNote ||
      mergedRules.agent_note ||
      parsed.decision_reason ||
      'Format validé et entraîné par l’Agent IA'
  ).slice(0, 240);
  const creatorRow = db
    .prepare('SELECT name FROM users WHERE id = ? LIMIT 1')
    .get(ownerId) as { name?: string } | undefined;
  const creatorName = String(creatorRow?.name || 'Trader Maître');

  if (existingFormat) {
    const learnedFormatId = Number(existingFormat.id);
    db.prepare(
      `UPDATE telegram_signal_formats
       SET template_preview = ?, extraction_rules_json = ?, sample_raw = ?,
           sample_symbol = ?, sample_action = ?, has_zone = ?, tp_count = ?,
           enabled = 1,
           source_type = CASE WHEN ? = 'manual_training' THEN 'manual_training' ELSE source_type END,
           decision_note = CASE WHEN ? != '' THEN ? ELSE decision_note END,
           use_count = use_count + 1, last_used_at = datetime('now')
       WHERE id = ?`
    ).run(
      templatePreview,
      rulesJson,
      sampleRaw,
      parsed.symbol,
      parsed.action,
      hasZoneInt,
      tpCount,
      sourceType,
      finalDecisionNote,
      finalDecisionNote,
      learnedFormatId
    );
    scheduleLocalConfigSync(ownerId, { actorName: creatorName });
    return { learnedFormatId, formatSaved: forceSave };
  }

  const ins = db
    .prepare(
      `INSERT INTO telegram_signal_formats (
        owner_user_id, created_by_name, signature, template_preview, extraction_rules_json,
        sample_raw, sample_symbol, sample_action, has_zone, tp_count,
        enabled, source_type, decision_note, use_count, last_used_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, datetime('now'))`
    )
    .run(
      ownerId,
      creatorName,
      signature,
      templatePreview,
      rulesJson,
      sampleRaw,
      parsed.symbol,
      parsed.action,
      hasZoneInt,
      tpCount,
      sourceType,
      finalDecisionNote
    );
  scheduleLocalConfigSync(ownerId, { actorName: creatorName });
  return { learnedFormatId: Number(ins.lastInsertRowid), formatSaved: true };
}

function resolveOwnerByokRuntime(ownerId: number): {
  priority: TelegramParsingPriority;
  provider: TelegramByokProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
  isServerGeminiFallback: boolean;
} {
  const row = getOrCreateTelegramSettingsRow(ownerId);
  const settings = serializeTelegramSettings(row);
  const encrypted = String(row.byok_api_key_enc || '').trim();
  const decryptedUserKey = encrypted ? decryptCredential(encrypted) || '' : '';
  const serverGeminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const useServerFallback =
    !decryptedUserKey && settings.byok_provider === 'gemini' && Boolean(serverGeminiKey);
  const apiKey = decryptedUserKey || (useServerFallback ? serverGeminiKey : '');
  const model = settings.byok_model.trim() || DEFAULT_BYOK_MODELS[settings.byok_provider];
  const baseUrl = settings.byok_base_url.trim() || DEFAULT_BYOK_BASE_URLS[settings.byok_provider];
  return {
    priority: settings.parsing_priority,
    provider: settings.byok_provider,
    apiKey,
    model,
    baseUrl,
    isServerGeminiFallback: useServerFallback,
  };
}

function listVisualExamplesForOwner(ownerId: number): TelegramVisualExample[] {
  return (
    db
      .prepare(
        `SELECT ve.*,
                COALESCE(NULLIF(ve.created_by_name, ''), u.name, 'Trader Maître') AS creator_name,
                tc.label AS channel_label,
                tc.channel_identifier AS channel_identifier
         FROM telegram_visual_examples ve
         LEFT JOIN users u ON u.id = ve.owner_user_id
         LEFT JOIN telegram_channels tc ON tc.id = ve.channel_id
         WHERE ve.owner_user_id = ? OR ve.owner_user_id IS NULL
         ORDER BY ve.use_count DESC, ve.id DESC
         LIMIT 200`
      )
      .all(ownerId) as Record<string, unknown>[]
  ).map(serializeTelegramVisualExample);
}

function selectFewShotVisualExamples(
  ownerId: number,
  channelId: number | null | undefined,
  maxExamples = 3
): TelegramVisionFewShotExample[] {
  const effectiveChannelId =
    channelId !== null && channelId !== undefined && Number.isFinite(Number(channelId))
      ? Number(channelId)
      : null;

  const rows = db
    .prepare(
      `SELECT ve.*,
              tc.label AS channel_label,
              tc.channel_identifier AS channel_identifier
       FROM telegram_visual_examples ve
       LEFT JOIN telegram_channels tc ON tc.id = ve.channel_id
       WHERE ve.enabled = 1
         AND (ve.owner_user_id = ? OR ve.owner_user_id IS NULL)
         AND (
           (? IS NOT NULL AND (ve.channel_id = ? OR ve.channel_id IS NULL))
           OR (? IS NULL AND ve.channel_id IS NULL)
         )
       ORDER BY
         CASE WHEN ? IS NOT NULL AND ve.channel_id = ? THEN 0 ELSE 1 END ASC,
         CASE WHEN ve.owner_user_id = ? THEN 0 ELSE 1 END ASC,
         ve.use_count DESC,
         ve.id DESC
       LIMIT 24`
    )
    .all(
      ownerId,
      effectiveChannelId,
      effectiveChannelId,
      effectiveChannelId,
      effectiveChannelId,
      effectiveChannelId,
      ownerId
    ) as Record<string, unknown>[];

  const selected: TelegramVisionFewShotExample[] = [];
  const seenSha = new Set<string>();

  for (const row of rows) {
    if (selected.length >= maxExamples) break;
    const relPath = String(row.image_rel_path || '').trim();
    if (!relPath) continue;
    const sha = String(row.image_sha256 || '').trim();
    if (sha && seenSha.has(sha)) continue;

    const stored = readStoredTelegramImage(relPath);
    if (!stored || stored.buffer.length === 0 || stored.buffer.length > MAX_TELEGRAM_IMAGE_BYTES) {
      continue;
    }

    const serialized = serializeTelegramVisualExample(row);
    if (sha) seenSha.add(sha);
    selected.push({
      id: serialized.id,
      channelId: serialized.channel_id,
      channelLabel: serialized.channel_label || serialized.channel_identifier,
      imageKind: serialized.image_kind,
      imageBase64: stored.buffer.toString('base64'),
      mimeType: stored.mimeType,
      captionSample: serialized.caption_sample,
      expectedSignal: serialized.expected_signal,
      visualNotes: serialized.visual_notes,
    });
  }

  return selected;
}

async function analyzeTelegramContentWithSettings(params: {
  ownerId: number;
  channelId?: number | null;
  rawText: string;
  imageBuffer?: Buffer | null;
  imageMimeType?: string;
  masterLot: number;
  tpMode: TpMode;
  autoTpRrRatio?: number;
  maxTpCount?: number;
  forceAi?: boolean;
  isTester?: boolean;
  manualTrain?: boolean;
  extraFormatHints?: Partial<SignalFormatRules>;
  decisionNote?: string;
}): Promise<{
  parsed: TelegramParsedSignal;
  parseSource: TelegramParseSource;
  learnedFormatId: number | null;
  formatSaved: boolean;
  plannedOrders: TelegramPlannedOrderPreview[];
  validationError: string | null;
}> {
  const {
    ownerId,
    channelId = null,
    rawText,
    imageBuffer = null,
    imageMimeType = 'image/jpeg',
    masterLot,
    tpMode,
    autoTpRrRatio = 2.0,
    maxTpCount,
    forceAi = false,
    isTester = false,
    manualTrain = false,
    extraFormatHints,
    decisionNote,
  } = params;
  const marketPrices = getEffectiveMarketPrices(ownerId);
  const settings = getTelegramSettings(ownerId);
  const byok = resolveOwnerByokRuntime(ownerId);
  const effectiveMaxTpCount =
    maxTpCount !== undefined ? maxTpCount : settings.max_tp_count ?? 0;

  const attachBrokerSymbol = (sig: TelegramParsedSignal): TelegramParsedSignal => {
    if (!sig.symbol) return sig;
    const mapped = resolveSymbolForOwnerTerminal(ownerId, sig.symbol);
    return {
      ...sig,
      symbol: mapped.canonical || sig.symbol,
      ...(mapped.brokerSymbol && mapped.brokerSymbol !== (mapped.canonical || sig.symbol)
        ? { broker_symbol: mapped.brokerSymbol }
        : {}),
    };
  };

  // Image (MT5 chart screenshot or text-card graphic) with optional text caption fallback
  if (imageBuffer) {
    const hasCaptionText = rawText.trim().length >= 6;
    if (byok.priority === 'regex_only' || !byok.apiKey) {
      if (hasCaptionText) {
        const captionLocal = parseTelegramSignalWithLocalParser(rawText, extraFormatHints);
        if (captionLocal.is_valid_signal && captionLocal.should_save_signal !== false) {
          const parsedWithBroker = attachBrokerSymbol({
            ...captionLocal,
            notes: captionLocal.notes
              ? `${captionLocal.notes} · Extrait depuis la légende texte (Vision inactive)`
              : 'Extrait depuis la légende texte (Vision inactive)',
          });
          const planned = buildTelegramPlannedOrders({
            parsed: parsedWithBroker,
            masterLot,
            tpMode,
            marketPrices,
            autoTpRrRatio,
            maxTpCount: effectiveMaxTpCount,
          });
          return {
            parsed: parsedWithBroker,
            parseSource: 'local_parser',
            learnedFormatId: null,
            formatSaved: false,
            plannedOrders: planned.orders,
            validationError: planned.error,
          };
        }
      }
      if (byok.priority === 'regex_only') {
        throw new Error(
          'La priorité « Regex + Smart Parser uniquement » ne peut pas analyser les images sans légende texte exploitable. Sélectionnez « Regex + Smart Parser → BYOK » et configurez votre clé API BYOK.'
        );
      }
      throw new Error(
        'Aucune clé BYOK configurée pour analyser les images Telegram (graphiques MT5 ou cartes texte). Ajoutez votre clé API (Gemini, OpenAI, Groq ou OpenRouter) dans Signaux Telegram > Configuration.'
      );
    }

    const fewShotExamples = selectFewShotVisualExamples(ownerId, channelId, 3);
    let parsed = await parseTelegramImageSignalWithByok({
      imageBase64: imageBuffer.toString('base64'),
      mimeType: imageMimeType,
      captionText: rawText,
      provider: byok.provider,
      apiKey: byok.apiKey,
      model: byok.model,
      baseUrl: byok.baseUrl,
      fewShotExamples,
    });
    const parseSource: TelegramParseSource = byok.isServerGeminiFallback ? 'gemini_vision' : 'byok_vision';

    if (!isTester && parsed.visual_example_ids && parsed.visual_example_ids.length > 0) {
      const incStmt = db.prepare(
        "UPDATE telegram_visual_examples SET use_count = use_count + 1, last_used_at = datetime('now') WHERE id = ?"
      );
      for (const veId of parsed.visual_example_ids) {
        incStmt.run(veId);
      }
    }

    if (!parsed.is_valid_signal || parsed.should_save_signal === false) {
      parsed = {
        ...parsed,
        is_valid_signal: false,
        should_save_signal: false,
        should_learn_format: false,
      };
      return {
        parsed,
        parseSource,
        learnedFormatId: null,
        formatSaved: false,
        plannedOrders: [],
        validationError: parsed.rejection_reason || parsed.decision_reason || 'Image ignorée par l’Agent IA.',
      };
    }

    parsed = attachBrokerSymbol(parsed);
    const planned = buildTelegramPlannedOrders({
      parsed,
      masterLot,
      tpMode,
      marketPrices,
      autoTpRrRatio,
      maxTpCount: effectiveMaxTpCount,
    });
    return {
      parsed,
      parseSource,
      learnedFormatId: null,
      formatSaved: false,
      plannedOrders: planned.orders,
      validationError: planned.error,
    };
  }

  // Check active learned format cache when Regex+Smart Parser is prioritized first (never skips BYOK when priority is byok_only or byok_then_regex)
  const { signature } = computeSignalStructuralSignature(rawText);
  if (
    !forceAi &&
    !manualTrain &&
    signature &&
    (byok.priority === 'regex_smart_then_byok' || byok.priority === 'regex_only')
  ) {
    const existingFormat = db
      .prepare('SELECT * FROM telegram_signal_formats WHERE signature = ? AND enabled = 1 LIMIT 1')
      .get(signature) as Record<string, unknown> | undefined;

    if (existingFormat) {
      let storedRules: Partial<SignalFormatRules> = {};
      try {
        storedRules = JSON.parse(String(existingFormat.extraction_rules_json || '{}')) as Partial<SignalFormatRules>;
      } catch {
        storedRules = {};
      }
      const mergedHints: Partial<SignalFormatRules> = {
        ...storedRules,
        ...(extraFormatHints || {}),
      };
      const local = extractSignalLocallyFromText(rawText, mergedHints);

      const rulesCompatible =
        local !== null &&
        local.parsed.is_valid_signal &&
        local.parsed.should_save_signal !== false &&
        (storedRules.has_zone === undefined || local.rules.has_zone === storedRules.has_zone) &&
        (!storedRules.has_sl || local.rules.has_sl) &&
        ((storedRules.tp_count || 0) === 0 || local.rules.tp_count > 0);

      if (local && rulesCompatible) {
        const parsedWithBroker = attachBrokerSymbol(local.parsed);
        const planned = buildTelegramPlannedOrders({
          parsed: parsedWithBroker,
          masterLot,
          tpMode,
          marketPrices,
          autoTpRrRatio,
          maxTpCount: effectiveMaxTpCount,
        });
        const formatId = Number(existingFormat.id);
        db.prepare(
          "UPDATE telegram_signal_formats SET use_count = use_count + 1, last_used_at = datetime('now') WHERE id = ?"
        ).run(formatId);

        return {
          parsed: parsedWithBroker,
          parseSource: 'learned_format',
          learnedFormatId: formatId,
          formatSaved: false,
          plannedOrders: planned.orders,
          validationError: planned.error,
        };
      }
    }
  }

  const runByokText = async (): Promise<{
    parsed: TelegramParsedSignal;
    parseSource: TelegramParseSource;
  }> => {
    if (!byok.apiKey) {
      throw new Error(
        `Aucune clé BYOK (${byok.provider}) configurée. Renseignez votre clé API dans Signaux Telegram > Configuration.`
      );
    }
    const parsedByok = await parseTelegramSignalWithByok({
      rawText,
      provider: byok.provider,
      apiKey: byok.apiKey,
      model: byok.model,
      baseUrl: byok.baseUrl,
    });
    return {
      parsed: parsedByok,
      parseSource: byok.isServerGeminiFallback ? 'gemini' : 'byok',
    };
  };

  let parsed: TelegramParsedSignal;
  let parseSource: TelegramParseSource;

  if (forceAi) {
    // Explicit "Forcer BYOK" in tester/trainer (or Regex if no BYOK key is present)
    if (byok.priority === 'regex_only' || !byok.apiKey) {
      parsed = parseTelegramSignalWithLocalParser(rawText, extraFormatHints);
      parseSource = 'local_parser';
    } else {
      const res = await runByokText();
      parsed = res.parsed;
      parseSource = res.parseSource;
    }
  } else if (byok.priority === 'regex_only') {
    parsed = parseTelegramSignalWithLocalParser(rawText, extraFormatHints);
    parseSource = 'local_parser';
  } else if (byok.priority === 'byok_only') {
    const res = await runByokText();
    parsed = res.parsed;
    parseSource = res.parseSource;
  } else if (byok.priority === 'byok_then_regex') {
    if (byok.apiKey) {
      try {
        const res = await runByokText();
        parsed = res.parsed;
        parseSource = res.parseSource;
      } catch (err) {
        parsed = parseTelegramSignalWithLocalParser(rawText, extraFormatHints);
        if (parsed.is_valid_signal) {
          parsed.notes = 'Repli Regex + Smart Parser Node.js (BYOK indisponible)';
        } else {
          const orig = err instanceof Error ? err.message : 'BYOK indisponible';
          parsed = buildEmptyInvalidSignal(`${parsed.rejection_reason} (${orig})`);
        }
        parseSource = 'local_parser';
      }
    } else {
      parsed = parseTelegramSignalWithLocalParser(rawText, extraFormatHints);
      parseSource = 'local_parser';
    }
  } else {
    // Default: 'regex_smart_then_byok' — instant Node.js Regex + Smart Parser first, BYOK on unrecognized formats
    const localResult = parseTelegramSignalWithLocalParser(rawText, extraFormatHints);
    if (localResult.is_valid_signal || !byok.apiKey) {
      parsed = localResult;
      parseSource = 'local_parser';
    } else {
      const res = await runByokText();
      parsed = res.parsed;
      parseSource = res.parseSource;
    }
  }

  // Sole Agent Authority: only retain signal & train format when Agent explicitly validates & approves saving
  const agentRetains = Boolean(parsed.is_valid_signal && parsed.should_save_signal !== false);
  if (!agentRetains) {
    parsed = {
      ...parsed,
      is_valid_signal: false,
      should_save_signal: false,
      should_learn_format: false,
    };
    return {
      parsed,
      parseSource,
      learnedFormatId: null,
      formatSaved: false,
      plannedOrders: [],
      validationError: parsed.rejection_reason || parsed.decision_reason || 'Message ignoré par l’Agent IA.',
    };
  }

  parsed = attachBrokerSymbol(parsed);

  const planned = buildTelegramPlannedOrders({
    parsed,
    masterLot,
    tpMode,
    marketPrices,
    autoTpRrRatio,
    maxTpCount: effectiveMaxTpCount,
  });

  const agentWantsLearn = parsed.should_learn_format !== false;
  const shouldSaveFormat =
    manualTrain || (agentWantsLearn && (isTester || !planned.error));

  const formatSourceType: TelegramFormatSourceType = manualTrain
    ? 'manual_training'
    : parseSource === 'byok' || parseSource === 'gemini'
      ? 'byok'
      : 'auto_agent';

  const learned = shouldSaveFormat
    ? upsertLearnedTelegramFormat({
        ownerId,
        rawText,
        parsed,
        sourceType: formatSourceType,
        extraHints: {
          ...extraFormatHints,
          learned_by:
            manualTrain
              ? 'manual'
              : parseSource === 'byok' || parseSource === 'gemini'
                ? 'byok'
                : 'regex_smart',
        },
        decisionNote,
        forceSave: manualTrain,
      })
    : { learnedFormatId: null, formatSaved: false };

  return {
    parsed,
    parseSource,
    learnedFormatId: learned.learnedFormatId,
    formatSaved: learned.formatSaved,
    plannedOrders: planned.orders,
    validationError: planned.error,
  };
}

function createSignalsFromTelegramMessage(params: {
  ownerId: number;
  messageId: number;
  channel: Record<string, unknown> | null;
  parsed: TelegramParsedSignal;
  actorName: string;
  parseSource?: TelegramParseSource;
  learnedFormatId?: number | null;
  forceExecutionMode?: 'auto' | 'manual';
  overrideLot?: number;
  overrideTpMode?: TpMode;
  overrideMaxTpCount?: number | null;
}): { status: import('./src/types.ts').TelegramMessageStatus; signalIds: number[]; error: string } {
  const {
    ownerId,
    messageId,
    channel,
    parsed,
    actorName,
    parseSource = 'gemini',
    learnedFormatId = null,
    forceExecutionMode,
    overrideLot,
    overrideTpMode,
    overrideMaxTpCount,
  } = params;

  const master = db
    .prepare(
      "SELECT * FROM mt5_accounts WHERE role = 'master' AND owner_user_id = ? AND telegram_enabled = 1 ORDER BY id ASC LIMIT 1"
    )
    .get(ownerId) as Record<string, unknown> | undefined;

  if (!master) {
    const anyMaster = db
      .prepare("SELECT id FROM mt5_accounts WHERE role = 'master' AND owner_user_id = ? LIMIT 1")
      .get(ownerId) as { id: number } | undefined;
    const err = anyMaster
      ? 'L’utilisation de Telegram est désactivée sur votre compte Maître MT5 (Menu Comptes MT5).'
      : 'Aucun compte Maître MT5 configuré dans votre espace.';
    db.prepare(
      "UPDATE telegram_messages SET status = 'AI_ERROR', parse_source = ?, learned_format_id = ?, parsed_json = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(parseSource, learnedFormatId, JSON.stringify(parsed), err, messageId);
    return { status: 'AI_ERROR', signalIds: [], error: err };
  }

  const {
    resolvedExecutionMode,
    resolvedTpMode,
    resolvedMasterLot,
    resolvedAutoTpRrRatio,
    resolvedMaxTpCount,
  } = resolveTelegramChannelExecutionParams({
    ownerId,
    channel,
    overrideLot,
    overrideTpMode,
    overrideMaxTpCount,
    forceExecutionMode,
  });

  let channelTargets: number[] = [];
  if (channel?.target_account_ids) {
    try {
      const arr = JSON.parse(String(channel.target_account_ids));
      if (Array.isArray(arr)) channelTargets = arr.map(Number);
    } catch {
      channelTargets = [];
    }
  }
  const targets = resolveTelegramTargetsForOwner(ownerId, channelTargets);

  const mappedSym = resolveSymbolForOwnerTerminal(ownerId, parsed.symbol);
  const parsedWithBroker: TelegramParsedSignal = {
    ...parsed,
    symbol: mappedSym.canonical || parsed.symbol,
    ...(mappedSym.brokerSymbol && mappedSym.brokerSymbol !== (mappedSym.canonical || parsed.symbol)
      ? { broker_symbol: mappedSym.brokerSymbol }
      : {}),
  };

  const planned = buildTelegramPlannedOrders({
    parsed: parsedWithBroker,
    masterLot: resolvedMasterLot,
    tpMode: resolvedTpMode,
    marketPrices: getEffectiveMarketPrices(ownerId),
    autoTpRrRatio: resolvedAutoTpRrRatio,
    maxTpCount: resolvedMaxTpCount,
  });

  const enrichedParsed = {
    ...parsedWithBroker,
    planned_orders: planned.orders,
  };

  if (planned.error || planned.orders.length === 0) {
    const errMsg = planned.error || 'Niveaux de prix incompatibles avec SL/TP.';
    db.prepare(
      "UPDATE telegram_messages SET status = 'INVALID_PRICES', parse_source = ?, learned_format_id = ?, parsed_json = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(parseSource, learnedFormatId, JSON.stringify(enrichedParsed), errMsg, messageId);
    return { status: 'INVALID_PRICES', signalIds: [], error: errMsg };
  }

  const channelLabel = String(
    channel?.label || channel?.channel_identifier || 'Telegram'
  ).slice(0, 40);
  syncAccountDailyTrackingDate(Number(master.id), Number(master.balance || 0));
  const freshMasterForTg =
    (db
      .prepare('SELECT * FROM mt5_accounts WHERE id = ?')
      .get(Number(master.id)) as Record<string, unknown> | undefined) || master;
  const masterLockedByDailyLimit = isAccountDailyTradingBlocked(freshMasterForTg);
  const effectiveExecutionMode: 'auto' | 'manual' =
    resolvedExecutionMode === 'auto' && !masterLockedByDailyLimit ? 'auto' : 'manual';

  if (resolvedExecutionMode === 'auto' && masterLockedByDailyLimit) {
    addLog({
      ownerUserId: ownerId,
      level: 'WARN',
      category: 'TELEGRAM',
      accountId: Number(master.id),
      actor: actorName,
      message: `Signal Telegram (${channelLabel}) mis en attente de validation : profit max journalier atteint sur ${String(freshMasterForTg.label)}`,
    });
  }

  const sigStatus = effectiveExecutionMode === 'auto' ? 'ACTIVE' : 'PENDING_VALIDATION';
  const createdIds: number[] = [];
  const hasMultiSetups = Array.isArray(parsed.setups) && parsed.setups.length > 0;

  const insertSig = db.prepare(
    `INSERT INTO signals (
      owner_user_id, master_account_id, telegram_message_id, symbol, order_type, lot,
      entry_price, sl, tp1, tp2, tp3, tp_targets_json, tp_mode, comment, status, target_account_ids, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (let i = 0; i < planned.orders.length; i++) {
    const ord = planned.orders[i];
    let extraTag = '';
    if (hasMultiSetups) {
      extraTag = ` · ${ord.tp_label || `Setup ${i + 1}`}${planned.orders.length > 1 ? ` (${i + 1}/${planned.orders.length})` : ''}`;
    } else if (ord.zone_role !== 'single') {
      const roleTag =
        ord.zone_role === 'min'
          ? 'Min'
          : ord.zone_role === 'mid'
            ? 'Milieu'
            : ord.zone_role === 'max'
              ? 'Max'
              : `Niv.${i + 1}`;
      extraTag = ` · Zone ${roleTag}${ord.tp_label ? `→${ord.tp_label}` : ''}${planned.orders.length > 1 ? ` (${i + 1}/${planned.orders.length})` : ''}`;
    } else if (ord.tp_label) {
      extraTag = ` · ${ord.tp_label}${planned.orders.length > 1 ? ` (${i + 1}/${planned.orders.length})` : ''}`;
    }
    const sigComment = `TG ${channelLabel}${extraTag}`.slice(0, 120);
    const ordTpTargets =
      Array.isArray(ord.tp_targets) && ord.tp_targets.length > 0
        ? ord.tp_targets
        : [ord.tp1, ord.tp2, ord.tp3].filter((v): v is number => v !== null && v > 0);

    const info = insertSig.run(
      ownerId,
      master.id,
      messageId,
      parsedWithBroker.symbol,
      ord.order_type,
      ord.lot,
      ord.entry_price,
      ord.sl,
      ord.tp1,
      ord.tp2,
      ord.tp3,
      JSON.stringify(ordTpTargets),
      resolvedTpMode,
      sigComment,
      sigStatus,
      JSON.stringify(targets),
      ownerId
    );
    const sigId = Number(info.lastInsertRowid);
    createdIds.push(sigId);

    if (effectiveExecutionMode === 'auto') {
      dispatchSignalToTargets(sigId, targets, actorName, 'WEB');
    }
  }

  const finalMsgStatus: import('./src/types.ts').TelegramMessageStatus =
    effectiveExecutionMode === 'auto' ? 'VALID_EXECUTED' : 'PENDING_VALIDATION';

  db.prepare(
    `UPDATE telegram_messages
     SET status = ?, parse_source = ?, learned_format_id = ?, parsed_json = ?, error_message = '', created_signal_ids = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    finalMsgStatus,
    parseSource,
    learnedFormatId,
    JSON.stringify(enrichedParsed),
    JSON.stringify(createdIds),
    messageId
  );

  const sourceTag =
    parseSource === 'learned_format'
      ? 'Format appris'
      : parseSource === 'local_parser'
        ? 'Regex + Smart Parser'
        : parseSource === 'byok_vision'
          ? 'BYOK Vision'
          : parseSource === 'byok'
            ? 'BYOK IA'
            : parseSource === 'gemini_vision'
              ? 'Vision IA Gemini'
              : 'IA Gemini';
  addLog({
    ownerUserId: ownerId,
    level: effectiveExecutionMode === 'auto' ? 'SUCCESS' : 'INFO',
    category: 'TELEGRAM',
    accountId: Number(master.id),
    signalId: createdIds[0] ?? null,
    actor: actorName,
    message:
      effectiveExecutionMode === 'auto'
        ? `Signal Telegram (${channelLabel} · ${sourceTag}) : ${parsed.action} ${parsed.symbol} → ${createdIds.length} ordre(s) envoyé(s) dans Ordres Maîtres Répliqués`
        : `Signal Telegram (${channelLabel} · ${sourceTag}) : ${parsed.action} ${parsed.symbol} → ${createdIds.length} ordre(s) en attente de validation`,
  });

  if (effectiveExecutionMode === 'auto') {
    evaluateTelegramPendingLastTpAutoClose(ownerId);
  }

  return { status: finalMsgStatus, signalIds: createdIds, error: '' };
}

function getChannelSignalContentMode(channel: Record<string, unknown> | null): TelegramSignalContentMode {
  const raw = String(channel?.signal_content_mode || 'both');
  return raw === 'text' || raw === 'image' || raw === 'both' ? raw : 'both';
}

async function ingestTelegramMessage(params: {
  ownerId: number;
  channel: Record<string, unknown> | null;
  channelLabel: string;
  channelIdentifier: string;
  externalMessageId: number;
  rawText: string;
  imageBuffer?: Buffer | null;
  imageMimeType?: string;
  imageExt?: string;
  imageSha256?: string;
  dateIso: string;
  actorName: string;
  skipAiIfTooOld?: boolean;
  forceAi?: boolean;
  isTester?: boolean;
  bypassContentModeFilter?: boolean;
  forceExecutionMode?: 'auto' | 'manual';
  overrideLot?: number;
  overrideTpMode?: TpMode;
  overrideMaxTpCount?: number | null;
}): Promise<{
  duplicated: boolean;
  skippedByChannelMode?: boolean;
  messageId: number;
  status: string;
  signalIds: number[];
  parseSource: TelegramParseSource;
  learnedFormatId: number | null;
  formatSaved?: boolean;
}> {
  const {
    ownerId,
    channel,
    channelLabel,
    channelIdentifier,
    externalMessageId,
    rawText,
    imageBuffer = null,
    imageMimeType = 'image/jpeg',
    imageExt = 'jpg',
    imageSha256 = '',
    dateIso,
    actorName,
    skipAiIfTooOld,
    forceAi = false,
    isTester = false,
    bypassContentModeFilter = false,
    forceExecutionMode,
    overrideLot,
    overrideTpMode,
    overrideMaxTpCount,
  } = params;

  const contentMode = bypassContentModeFilter ? 'both' : getChannelSignalContentMode(channel);
  const cleanText = String(rawText || '').trim();
  const effectiveImageBuffer = contentMode === 'text' ? null : imageBuffer;

  if (contentMode === 'text' && !cleanText) {
    return {
      duplicated: true,
      skippedByChannelMode: true,
      messageId: 0,
      status: 'IGNORED_NON_SIGNAL',
      signalIds: [],
      parseSource: 'none',
      learnedFormatId: null,
    };
  }
  if (contentMode === 'image' && !effectiveImageBuffer) {
    return {
      duplicated: true,
      skippedByChannelMode: true,
      messageId: 0,
      status: 'IGNORED_NON_SIGNAL',
      signalIds: [],
      parseSource: 'none',
      learnedFormatId: null,
    };
  }
  if (!cleanText && !effectiveImageBuffer) {
    return {
      duplicated: true,
      skippedByChannelMode: true,
      messageId: 0,
      status: 'IGNORED_NON_SIGNAL',
      signalIds: [],
      parseSource: 'none',
      learnedFormatId: null,
    };
  }

  const effSha = effectiveImageBuffer
    ? imageSha256 || crypto.createHash('sha256').update(effectiveImageBuffer).digest('hex')
    : '';
  const channelId = channel ? Number(channel.id) : null;
  const contentHash = hashTelegramContent(cleanText, effSha);

  if (channelId && externalMessageId > 0) {
    const dup = db
      .prepare('SELECT id, status, parse_source, learned_format_id FROM telegram_messages WHERE channel_id = ? AND external_message_id = ? LIMIT 1')
      .get(channelId, externalMessageId) as
      | { id: number; status: string; parse_source?: string; learned_format_id?: number | null }
      | undefined;
    if (dup) {
      return {
        duplicated: true,
        messageId: dup.id,
        status: dup.status,
        signalIds: [],
        parseSource: (dup.parse_source as TelegramParseSource) || 'none',
        learnedFormatId: dup.learned_format_id ?? null,
      };
    }
  } else if (channelId) {
    const dupHash = db
      .prepare(
        "SELECT id, status, parse_source, learned_format_id FROM telegram_messages WHERE channel_id = ? AND content_hash = ? AND datetime(created_at, '+15 minutes') > datetime('now') LIMIT 1"
      )
      .get(channelId, contentHash) as
      | { id: number; status: string; parse_source?: string; learned_format_id?: number | null }
      | undefined;
    if (dupHash) {
      return {
        duplicated: true,
        messageId: dupHash.id,
        status: dupHash.status,
        signalIds: [],
        parseSource: (dupHash.parse_source as TelegramParseSource) || 'none',
        learnedFormatId: dupHash.learned_format_id ?? null,
      };
    }
  }

  let imageRelPath = '';
  let savedSha = effSha;
  if (effectiveImageBuffer) {
    const saved = saveTelegramMessageImageFile(ownerId, effectiveImageBuffer, imageExt);
    imageRelPath = saved.relPath;
    savedSha = saved.sha256;
  }

  const mediaKind: TelegramMediaKind =
    effectiveImageBuffer && cleanText ? 'image+text' : effectiveImageBuffer ? 'image' : 'text';
  const storedRawText = cleanText || (effectiveImageBuffer ? '[Signal par image Telegram]' : '');

  const info = db
    .prepare(
      `INSERT INTO telegram_messages (
        owner_user_id, channel_id, channel_label, channel_identifier,
        external_message_id, content_hash, raw_text, media_kind, image_sha256, image_rel_path,
        message_date, status, parse_source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PARSING', 'none')`
    )
    .run(
      ownerId,
      channelId,
      channelLabel,
      channelIdentifier,
      externalMessageId,
      contentHash,
      storedRawText,
      mediaKind,
      savedSha,
      imageRelPath,
      dateIso
    );
  const msgId = Number(info.lastInsertRowid);

  // Guard against executing stale historical channel messages (> 30 min old) during initial sync
  if (skipAiIfTooOld) {
    const parsedMs = Date.parse(dateIso);
    if (!Number.isNaN(parsedMs) && Date.now() - parsedMs > 30 * 60 * 1000) {
      const reason = 'Message historique antérieur à l’activation (> 30 min) importé sans exécution automatique.';
      db.prepare(
        "UPDATE telegram_messages SET status = 'IGNORED_NON_SIGNAL', parse_source = 'none', error_message = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(reason, msgId);
      return {
        duplicated: false,
        messageId: msgId,
        status: 'IGNORED_NON_SIGNAL',
        signalIds: [],
        parseSource: 'none',
        learnedFormatId: null,
      };
    }
  }

  try {
    const { resolvedMasterLot, resolvedTpMode, resolvedAutoTpRrRatio, resolvedMaxTpCount } =
      resolveTelegramChannelExecutionParams({
        ownerId,
        channel,
        overrideLot,
        overrideTpMode,
        overrideMaxTpCount,
        forceExecutionMode,
      });

    const analyzed = await analyzeTelegramContentWithSettings({
      ownerId,
      channelId,
      rawText: cleanText,
      imageBuffer: effectiveImageBuffer,
      imageMimeType,
      masterLot: resolvedMasterLot,
      tpMode: resolvedTpMode,
      autoTpRrRatio: resolvedAutoTpRrRatio,
      maxTpCount: resolvedMaxTpCount,
      forceAi,
      isTester,
    });
    const parsed = analyzed.parsed;
    const parseSource = analyzed.parseSource;
    const learnedFormatId = analyzed.learnedFormatId;

    if (!parsed.is_valid_signal) {
      db.prepare(
        "UPDATE telegram_messages SET status = 'IGNORED_NON_SIGNAL', parse_source = ?, learned_format_id = ?, parsed_json = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(
        parseSource,
        learnedFormatId,
        JSON.stringify(parsed),
        parsed.rejection_reason || 'Non reconnu comme signal.',
        msgId
      );
      return {
        duplicated: false,
        messageId: msgId,
        status: 'IGNORED_NON_SIGNAL',
        signalIds: [],
        parseSource,
        learnedFormatId,
        formatSaved: analyzed.formatSaved,
      };
    }

    const res = createSignalsFromTelegramMessage({
      ownerId,
      messageId: msgId,
      channel,
      parsed,
      actorName,
      parseSource,
      learnedFormatId,
      forceExecutionMode,
      overrideLot,
      overrideTpMode,
      overrideMaxTpCount,
    });
    return {
      duplicated: false,
      messageId: msgId,
      status: res.status,
      signalIds: res.signalIds,
      parseSource,
      learnedFormatId,
      formatSaved: analyzed.formatSaved,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Erreur Gemini AI lors de l’analyse.';
    db.prepare(
      "UPDATE telegram_messages SET status = 'AI_ERROR', parse_source = 'none', error_message = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(errMsg.slice(0, 300), msgId);
    return {
      duplicated: false,
      messageId: msgId,
      status: 'AI_ERROR',
      signalIds: [],
      parseSource: 'none',
      learnedFormatId: null,
    };
  }
}

const telegramSyncLocks = new Set<number>();
const lastTelegramPollAt = new Map<number, number>();

async function syncOwnerTelegramChannels(
  ownerId: number,
  options?: { channelId?: number; ignoreDisabled?: boolean }
): Promise<{ fetchedCount: number; newMessagesCount: number; errors: string[] }> {
  if (telegramSyncLocks.has(ownerId)) {
    return { fetchedCount: 0, newMessagesCount: 0, errors: [] };
  }
  telegramSyncLocks.add(ownerId);

  const errors: string[] = [];
  let fetchedCount = 0;
  let newMessagesCount = 0;

  try {
    const settingsRow = getOrCreateTelegramSettingsRow(ownerId);
    const settings = serializeTelegramSettings(settingsRow);
    if (!settings.telegram_enabled && !options?.ignoreDisabled) {
      return { fetchedCount: 0, newMessagesCount: 0, errors: ['Module Telegram désactivé.'] };
    }

    const channels = (
      options?.channelId
        ? db
            .prepare('SELECT * FROM telegram_channels WHERE owner_user_id = ? AND id = ?')
            .all(ownerId, options.channelId)
        : db
            .prepare('SELECT * FROM telegram_channels WHERE owner_user_id = ? AND enabled = 1 ORDER BY id ASC')
            .all(ownerId)
    ) as Record<string, unknown>[];

    if (channels.length === 0) {
      return { fetchedCount: 0, newMessagesCount: 0, errors: [] };
    }

    // Decrypt personal MTProto credentials if connected
    const personalApiId =
      settingsRow.personal_api_id !== null && settingsRow.personal_api_id !== undefined
        ? Number(settingsRow.personal_api_id)
        : 0;
    const personalApiHash = settingsRow.personal_api_hash_enc
      ? decryptCredential(String(settingsRow.personal_api_hash_enc))
      : null;
    const personalSession = settingsRow.personal_session_enc
      ? decryptCredential(String(settingsRow.personal_session_enc))
      : null;
    const hasPersonalCreds =
      Boolean(settingsRow.personal_connected) &&
      personalApiId > 0 &&
      Boolean(personalApiHash) &&
      Boolean(personalSession);

    // 1. Poll Mon Bot API ONLY if channel uses bot_api, or numeric ID without personal_account fallback
    const botTokenEnc = String(settingsRow.bot_token_enc || '').trim();
    const botToken = botTokenEnc ? decryptCredential(botTokenEnc) : null;
    const needsBot = channels.some(
      (c) =>
        c.source_mode === 'bot_api' ||
        (c.channel_type === 'id' && c.source_mode !== 'personal_account' && (!hasPersonalCreds || Boolean(botTokenEnc)))
    );

    if (needsBot && botToken) {
      try {
        const offset = Number(settingsRow.bot_update_offset || 0);
        const batch = await fetchTelegramBotUpdates(botToken, offset);
        if (batch.nextOffset > offset) {
          db.prepare("UPDATE telegram_settings SET bot_update_offset = ?, updated_at = datetime('now') WHERE owner_user_id = ?").run(
            batch.nextOffset,
            ownerId
          );
        }

        for (const msg of batch.messages) {
          const matchedChannel = channels.find((c) => {
            if (c.source_mode !== 'bot_api' && c.channel_type !== 'id') return false;
            if (c.source_mode === 'personal_account') return false;
            const norm = String(c.normalized_identifier);
            return (msg.chatId && norm === msg.chatId) || (msg.chatUsername && norm === msg.chatUsername);
          });
          if (!matchedChannel) continue;

          const chMode = getChannelSignalContentMode(matchedChannel);
          if (chMode === 'text' && !msg.text.trim()) continue;
          if (chMode === 'image' && !msg.telegramFileId) continue;

          fetchedCount++;
          const chId = Number(matchedChannel.id);

          let downloadedImg: { buffer: Buffer; mimeType: string; ext: string } | null = null;
          if (msg.telegramFileId && chMode !== 'text') {
            try {
              downloadedImg = await downloadTelegramBotFile(botToken, msg.telegramFileId);
            } catch (dlErr) {
              errors.push(
                `${String(matchedChannel.channel_identifier)} média : ${
                  dlErr instanceof Error ? dlErr.message : 'Erreur téléchargement image'
                }`
              );
              if (chMode === 'image' && !msg.text.trim()) continue;
            }
          }

          const ingestRes = await ingestTelegramMessage({
            ownerId,
            channel: matchedChannel,
            channelLabel: String(matchedChannel.label || matchedChannel.channel_identifier),
            channelIdentifier: String(matchedChannel.channel_identifier),
            externalMessageId: msg.externalMessageId,
            rawText: msg.text,
            imageBuffer: downloadedImg?.buffer ?? null,
            imageMimeType: downloadedImg?.mimeType,
            imageExt: downloadedImg?.ext,
            dateIso: msg.dateIso,
            actorName: 'Mon Bot Telegram',
            skipAiIfTooOld: true,
          });
          if (!ingestRes.duplicated) newMessagesCount++;

          db.prepare(
            "UPDATE telegram_channels SET last_external_message_id = MAX(last_external_message_id, ?), last_synced_at = datetime('now'), last_error = '' WHERE id = ?"
          ).run(msg.externalMessageId, chId);
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Erreur Mon Bot Telegram API';
        errors.push(errMsg);
        for (const ch of channels) {
          if (ch.source_mode === 'bot_api' || (ch.channel_type === 'id' && ch.source_mode !== 'personal_account')) {
            db.prepare('UPDATE telegram_channels SET last_error = ? WHERE id = ?').run(errMsg, ch.id);
          }
        }
      }
    } else if (needsBot && botTokenEnc && !botToken) {
      const msgErr = 'Le jeton de Mon Bot Telegram doit être ré-enregistré dans Configuration.';
      errors.push(msgErr);
      for (const ch of channels) {
        if (ch.source_mode === 'bot_api' || (ch.channel_type === 'id' && ch.source_mode !== 'personal_account')) {
          db.prepare('UPDATE telegram_channels SET last_error = ? WHERE id = ?').run(msgErr, ch.id);
        }
      }
    } else if (needsBot && !botTokenEnc) {
      const msgErr =
        'Jeton de Mon Bot Telegram requis pour ce canal privé (-100…), ou connectez votre Compte Telegram Personnel (MTProto).';
      errors.push(msgErr);
      for (const ch of channels) {
        if (ch.source_mode === 'bot_api' || (ch.channel_type === 'id' && ch.source_mode !== 'personal_account' && !hasPersonalCreds)) {
          db.prepare('UPDATE telegram_channels SET last_error = ? WHERE id = ?').run(msgErr, ch.id);
        }
      }
    }

    // Helper for MTProto personal account sync of a single channel
    const syncChannelViaPersonalMtproto = async (ch: Record<string, unknown>) => {
      const chId = Number(ch.id);
      if (!hasPersonalCreds || !personalApiHash || !personalSession) {
        throw new Error(
          'Compte Telegram personnel non connecté. Connectez-le via votre numéro de téléphone dans Configuration (bloc Compte Telegram Personnel).'
        );
      }
      const chMode = getChannelSignalContentMode(ch);
      const lastExtId = Number(ch.last_external_message_id || 0);
      const isInitialSync = !ch.last_synced_at && lastExtId === 0;

      const msgs = await fetchPersonalTelegramChannelMessages({
        ownerId,
        apiId: personalApiId,
        apiHash: personalApiHash,
        sessionString: personalSession,
        channelIdentifier: String(ch.normalized_identifier),
        minExternalMessageId: lastExtId,
        limit: 15,
        downloadImages: chMode !== 'text',
      });
      fetchedCount += msgs.length;

      const sliceToIngest = isInitialSync ? msgs.slice(-5) : msgs;
      let maxId = lastExtId;
      for (const msg of sliceToIngest) {
        if (msg.externalMessageId > maxId) maxId = msg.externalMessageId;
        if (chMode === 'text' && !msg.text.trim()) continue;
        if (chMode === 'image' && !msg.imageBuffer) continue;

        const ingestRes = await ingestTelegramMessage({
          ownerId,
          channel: ch,
          channelLabel: String(ch.label || ch.channel_identifier),
          channelIdentifier: String(ch.channel_identifier),
          externalMessageId: msg.externalMessageId,
          rawText: msg.text,
          imageBuffer: msg.imageBuffer,
          imageMimeType: msg.imageMimeType,
          imageExt: msg.imageExt,
          dateIso: msg.dateIso,
          actorName: `Telegram Perso (${String(ch.channel_identifier)})`,
          skipAiIfTooOld: true,
        });
        if (!ingestRes.duplicated) newMessagesCount++;
      }
      if (msgs.length > 0) {
        maxId = Math.max(maxId, ...msgs.map((m) => m.externalMessageId));
      }
      db.prepare(
        "UPDATE telegram_channels SET last_external_message_id = ?, last_synced_at = datetime('now'), last_error = '' WHERE id = ?"
      ).run(maxId, chId);
    };

    // 2. Poll channels via Personal MTProto or Public Web (+ seamless MTProto fallback on 'auto')
    for (const ch of channels) {
      if (ch.source_mode === 'bot_api') continue;
      if (ch.channel_type === 'id' && ch.source_mode !== 'personal_account' && (!hasPersonalCreds || Boolean(botToken))) {
        continue;
      }

      const chId = Number(ch.id);
      const chMode = getChannelSignalContentMode(ch);
      const lastExtId = Number(ch.last_external_message_id || 0);
      const isInitialSync = !ch.last_synced_at && lastExtId === 0;

      // Explicit personal_account mode or numeric ID with connected personal account (and no bot)
      if (ch.source_mode === 'personal_account' || ch.channel_type === 'id') {
        try {
          await syncChannelViaPersonalMtproto(ch);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Erreur lecture Compte Telegram Personnel';
          errors.push(`${String(ch.channel_identifier)} : ${errMsg}`);
          db.prepare('UPDATE telegram_channels SET last_error = ? WHERE id = ?').run(
            errMsg.slice(0, 240),
            chId
          );
        }
        continue;
      }

      // Username channels: try public web t.me/s/ first, fallback to Personal MTProto on 'auto'
      try {
        const msgs = await fetchPublicTelegramChannelMessages(
          String(ch.normalized_identifier),
          lastExtId
        );
        fetchedCount += msgs.length;

        const sliceToIngest = isInitialSync ? msgs.slice(-5) : msgs;
        let maxId = lastExtId;
        for (const msg of sliceToIngest) {
          if (msg.externalMessageId > maxId) maxId = msg.externalMessageId;
          if (chMode === 'text' && !msg.text.trim()) continue;
          if (chMode === 'image' && !msg.imageUrl) continue;

          let downloadedImg: { buffer: Buffer; mimeType: string; ext: string } | null = null;
          if (msg.imageUrl && chMode !== 'text') {
            try {
              downloadedImg = await downloadPublicTelegramImage(msg.imageUrl);
            } catch (dlErr) {
              errors.push(
                `${String(ch.channel_identifier)} média : ${
                  dlErr instanceof Error ? dlErr.message : 'Erreur téléchargement image'
                }`
              );
              if (chMode === 'image') continue;
            }
          }

          const ingestRes = await ingestTelegramMessage({
            ownerId,
            channel: ch,
            channelLabel: String(ch.label || ch.channel_identifier),
            channelIdentifier: String(ch.channel_identifier),
            externalMessageId: msg.externalMessageId,
            rawText: msg.text,
            imageBuffer: downloadedImg?.buffer ?? null,
            imageMimeType: downloadedImg?.mimeType,
            imageExt: downloadedImg?.ext,
            dateIso: msg.dateIso,
            actorName: `Telegram ${String(ch.channel_identifier)}`,
            skipAiIfTooOld: true,
          });
          if (!ingestRes.duplicated) newMessagesCount++;
        }
        if (msgs.length > 0) {
          const absoluteMax = Math.max(...msgs.map((m) => m.externalMessageId), maxId);
          maxId = Math.max(maxId, absoluteMax);
        }
        db.prepare(
          "UPDATE telegram_channels SET last_external_message_id = ?, last_synced_at = datetime('now'), last_error = '' WHERE id = ?"
        ).run(maxId, chId);
      } catch (err) {
        const rawErrMsg = err instanceof Error ? err.message : 'Erreur synchronisation canal public';
        const previewDisabled = rawErrMsg.includes("n'a pas d'aperçu public web activé");

        if (previewDisabled && ch.source_mode === 'auto' && hasPersonalCreds) {
          try {
            await syncChannelViaPersonalMtproto(ch);
            continue;
          } catch (mtErr) {
            const mtErrMsg = mtErr instanceof Error ? mtErr.message : rawErrMsg;
            errors.push(`${String(ch.channel_identifier)} : ${mtErrMsg}`);
            db.prepare('UPDATE telegram_channels SET last_error = ? WHERE id = ?').run(
              mtErrMsg.slice(0, 240),
              chId
            );
            continue;
          }
        }

        const displayErr =
          previewDisabled && !hasPersonalCreds
            ? `Le canal ${String(ch.channel_identifier)} n'a pas d'aperçu public web activé. Connectez votre Compte Telegram Personnel (MTProto) dans Configuration pour le suivre en simple abonné.`
            : rawErrMsg;
        errors.push(`${String(ch.channel_identifier)} : ${displayErr}`);
        db.prepare('UPDATE telegram_channels SET last_error = ? WHERE id = ?').run(
          displayErr.slice(0, 240),
          chId
        );
      }
    }

    if (newMessagesCount > 0) {
      broadcastSnapshot();
    } else if (errors.length > 0) {
      broadcastSnapshot(ownerId);
    }

    return { fetchedCount, newMessagesCount, errors };
  } finally {
    telegramSyncLocks.delete(ownerId);
  }
}

app.get(
  '/api/telegram/state',
  requireAuth,
  requireActiveSubscription,
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const settings = getTelegramSettings(ownerId);
    const channelStatsMap = getTelegramChannelStatsMap(ownerId);
    const channels = (
      db
        .prepare('SELECT * FROM telegram_channels WHERE owner_user_id = ? ORDER BY id DESC')
        .all(ownerId) as Record<string, unknown>[]
    ).map((ch) => serializeTelegramChannel(ch, channelStatsMap));
    const messages = (
      db
        .prepare('SELECT * FROM telegram_messages WHERE owner_user_id = ? ORDER BY id DESC LIMIT 120')
        .all(ownerId) as Record<string, unknown>[]
    ).map(serializeTelegramMessage);
    const formats = (
      db
        .prepare(
          `SELECT f.*, COALESCE(NULLIF(f.created_by_name, ''), u.name, 'Trader Maître') as creator_name
           FROM telegram_signal_formats f
           LEFT JOIN users u ON u.id = f.owner_user_id
           ORDER BY f.use_count DESC, f.id DESC
           LIMIT 200`
        )
        .all() as Record<string, unknown>[]
    ).map(serializeTelegramFormat);
    const visualExamples = listVisualExamplesForOwner(ownerId);
    res.json({ settings, channels, messages, formats, visualExamples });
  }
);

app.get(
  '/api/telegram/formats',
  requireAuth,
  requireActiveSubscription,
  (_req: AuthedRequest, res) => {
    const formats = (
      db
        .prepare(
          `SELECT f.*, COALESCE(NULLIF(f.created_by_name, ''), u.name, 'Trader Maître') as creator_name
           FROM telegram_signal_formats f
           LEFT JOIN users u ON u.id = f.owner_user_id
           ORDER BY f.use_count DESC, f.id DESC
           LIMIT 200`
        )
        .all() as Record<string, unknown>[]
    ).map(serializeTelegramFormat);
    res.json({ formats });
  }
);

app.post(
  '/api/telegram/formats/train',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const rawText = String(req.body?.raw_text || '').trim();
    if (!rawText || rawText.length < 6) {
      res.status(400).json({ error: 'Fournissez un exemple de message signal (au moins 6 caractères).' });
      return;
    }

    const saveFormat = Boolean(req.body?.save_format);
    const forceAi = Boolean(req.body?.force_ai);
    const defaultSymbol = String(req.body?.default_symbol || '').trim();
    const agentNote = String(req.body?.agent_note || '').trim();
    const parseCsvHints = (val: unknown): string[] | undefined => {
      if (Array.isArray(val)) {
        const list = val.map((x) => String(x || '').trim()).filter(Boolean);
        return list.length > 0 ? list : undefined;
      }
      if (typeof val === 'string' && val.trim()) {
        const list = val
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
        return list.length > 0 ? list : undefined;
      }
      return undefined;
    };

    const extraFormatHints: Partial<SignalFormatRules> = {
      ...(defaultSymbol ? { default_symbol: defaultSymbol } : {}),
      ...(agentNote ? { agent_note: agentNote } : {}),
      ...(parseCsvHints(req.body?.buy_keywords)
        ? { buy_keywords: parseCsvHints(req.body?.buy_keywords) }
        : {}),
      ...(parseCsvHints(req.body?.sell_keywords)
        ? { sell_keywords: parseCsvHints(req.body?.sell_keywords) }
        : {}),
      ...(parseCsvHints(req.body?.sl_labels)
        ? { sl_labels: parseCsvHints(req.body?.sl_labels) }
        : {}),
      ...(parseCsvHints(req.body?.tp_labels)
        ? { tp_labels: parseCsvHints(req.body?.tp_labels) }
        : {}),
      ...(parseCsvHints(req.body?.entry_labels)
        ? { entry_labels: parseCsvHints(req.body?.entry_labels) }
        : {}),
    };

    try {
      const settings = getTelegramSettings(ownerId);
      const analyzed = await analyzeTelegramContentWithSettings({
        ownerId,
        rawText,
        masterLot: settings.default_lot,
        tpMode: settings.default_tp_mode,
        autoTpRrRatio: settings.auto_tp_rr_ratio ?? 2.0,
        maxTpCount: settings.max_tp_count ?? 0,
        forceAi,
        isTester: true,
        manualTrain: saveFormat,
        extraFormatHints,
        decisionNote: agentNote || undefined,
      });

      const { signature, templatePreview: rawTemplatePreview } = computeSignalStructuralSignature(rawText);
      const ipdaCompact =
        analyzed.parsed.ipda ||
        buildCompactIpdaPayload({
          rawText,
          isValidSignal: analyzed.parsed.is_valid_signal,
          symbol: analyzed.parsed.symbol,
          action: analyzed.parsed.action,
          entryMin: analyzed.parsed.entry_min,
          entryMax: analyzed.parsed.entry_max,
          sl: analyzed.parsed.sl,
          tpTargets:
            analyzed.parsed.tp_targets ||
            [analyzed.parsed.tp1, analyzed.parsed.tp2, analyzed.parsed.tp3].filter(
              (x): x is number => typeof x === 'number'
            ),
        });
      const templatePreview = ipdaCompact.is_valid_ipda_signal
        ? buildCompactIpdaTemplatePreview(ipdaCompact)
        : rawTemplatePreview;
      const savedFormatRow = analyzed.learnedFormatId
        ? (db
            .prepare(
              `SELECT f.*, COALESCE(NULLIF(f.created_by_name, ''), u.name, 'Trader Maître') as creator_name
               FROM telegram_signal_formats f
               LEFT JOIN users u ON u.id = f.owner_user_id
               WHERE f.id = ? LIMIT 1`
            )
            .get(analyzed.learnedFormatId) as Record<string, unknown> | undefined)
        : undefined;

      if (saveFormat && analyzed.learnedFormatId) {
        addLog({
          ownerUserId: ownerId,
          level: 'SUCCESS',
          category: 'TELEGRAM',
          actor: req.user?.name || 'Entraînement IA',
          message: `Format #${analyzed.learnedFormatId} (${analyzed.parsed.symbol} ${analyzed.parsed.action}) entraîné et enregistré pour l’Agent IA`,
        });
        broadcastSnapshot();
      }

      res.json({
        ok: true,
        saved: Boolean(saveFormat && analyzed.learnedFormatId),
        signature,
        template_preview: templatePreview,
        ipda_compact: ipdaCompact,
        ipda_json: formatCompactIpdaJson(ipdaCompact),
        parse_source: analyzed.parseSource,
        parsed: { ...analyzed.parsed, ipda: ipdaCompact, planned_orders: analyzed.plannedOrders },
        validationError: analyzed.validationError,
        learned_format_id: analyzed.learnedFormatId,
        format: savedFormatRow ? serializeTelegramFormat(savedFormatRow) : null,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Erreur lors de l’entraînement du format par l’Agent IA.',
      });
    }
  }
);

app.patch(
  '/api/telegram/formats/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const fmtId = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM telegram_signal_formats WHERE id = ? LIMIT 1')
      .get(fmtId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Format de signal introuvable.' });
      return;
    }

    const nextEnabled =
      req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : Number(existing.enabled ?? 1);
    const nextNote =
      req.body?.decision_note !== undefined
        ? String(req.body.decision_note || '').slice(0, 240)
        : String(existing.decision_note || '');

    db.prepare('UPDATE telegram_signal_formats SET enabled = ?, decision_note = ? WHERE id = ?').run(
      nextEnabled,
      nextNote,
      fmtId
    );

    const updated = db
      .prepare(
        `SELECT f.*, COALESCE(NULLIF(f.created_by_name, ''), u.name, 'Trader Maître') as creator_name
         FROM telegram_signal_formats f
         LEFT JOIN users u ON u.id = f.owner_user_id
         WHERE f.id = ? LIMIT 1`
      )
      .get(fmtId) as Record<string, unknown>;

    addLog({
      ownerUserId: req.user!.id,
      level: 'INFO',
      category: 'TELEGRAM',
      actor: req.user?.name || 'Agent Telegram',
      message: `Format #${fmtId} (${String(existing.sample_symbol || 'modèle')}) ${nextEnabled ? 'activé' : 'désactivé'}`,
    });

    scheduleLocalConfigSync(req.user!.id, { actorName: req.user?.name });
    broadcastSnapshot();
    res.json({ ok: true, format: serializeTelegramFormat(updated) });
  }
);

app.delete(
  '/api/telegram/formats/:id',
  requireAuth,
  requireRoles('super_admin'),
  (req: AuthedRequest, res) => {
    const fmtId = Number(req.params.id);
    const existing = db
      .prepare('SELECT id, owner_user_id, sample_symbol, template_preview FROM telegram_signal_formats WHERE id = ?')
      .get(fmtId) as { id: number; owner_user_id?: number | null; sample_symbol: string; template_preview: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Format de signal introuvable.' });
      return;
    }

    db.prepare('DELETE FROM telegram_signal_formats WHERE id = ?').run(fmtId);
    db.prepare('UPDATE telegram_messages SET learned_format_id = NULL WHERE learned_format_id = ?').run(fmtId);

    addLog({
      ownerUserId: req.user!.id,
      level: 'INFO',
      category: 'TELEGRAM',
      actor: req.user?.name || 'Super Admin',
      message: `Format de signal global #${fmtId} (${existing.sample_symbol || 'modèle'}) supprimé par Super Admin`,
    });

    scheduleLocalConfigSync(existing.owner_user_id || req.user!.id, { actorName: req.user?.name });
    broadcastSnapshot();
    res.json({ ok: true });
  }
);

app.get(
  '/api/telegram/visual-examples',
  requireAuth,
  requireActiveSubscription,
  (req: AuthedRequest, res) => {
    const examples = listVisualExamplesForOwner(req.user!.id);
    res.json({ examples });
  }
);

app.get('/api/telegram/visual-examples/:id/image', requireAuth, (req: AuthedRequest, res) => {
  const exampleId = Number(req.params.id);
  const row = db
    .prepare('SELECT id, owner_user_id, image_rel_path FROM telegram_visual_examples WHERE id = ? LIMIT 1')
    .get(exampleId) as { id: number; owner_user_id: number | null; image_rel_path: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Exemple visuel introuvable.' });
    return;
  }
  if (
    req.user!.role !== 'super_admin' &&
    row.owner_user_id !== null &&
    Number(row.owner_user_id) !== req.user!.id
  ) {
    res.status(403).json({ error: 'Accès non autorisé à cet exemple visuel.' });
    return;
  }
  const stored = readStoredTelegramImage(row.image_rel_path);
  if (!stored) {
    res.status(404).json({ error: 'Image associée introuvable sur le disque.' });
    return;
  }
  res.setHeader('Content-Type', stored.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=120');
  res.send(stored.buffer);
});

app.post(
  '/api/telegram/visual-examples/test',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const sourceMessageId = req.body?.source_message_id ? Number(req.body.source_message_id) : null;
    const channelId =
      req.body?.channel_id !== undefined && req.body?.channel_id !== null && req.body?.channel_id !== ''
        ? Number(req.body.channel_id)
        : null;
    const caption = String(req.body?.caption || '').trim();
    const imageBase64 = typeof req.body?.image_base64 === 'string' ? req.body.image_base64 : '';

    let imgBuf: Buffer | null = null;
    let imgMime = 'image/jpeg';

    if (imageBase64.trim().length > 0) {
      try {
        const parsedImg = parseUploadedTelegramImageBase64(imageBase64);
        imgBuf = parsedImg.buffer;
        imgMime = parsedImg.mimeType;
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Image invalide.' });
        return;
      }
    } else if (sourceMessageId) {
      const msgRow = db
        .prepare('SELECT id, owner_user_id, image_rel_path FROM telegram_messages WHERE id = ? LIMIT 1')
        .get(sourceMessageId) as
        | { id: number; owner_user_id: number; image_rel_path: string }
        | undefined;
      if (!msgRow || (req.user!.role !== 'super_admin' && Number(msgRow.owner_user_id) !== ownerId)) {
        res.status(404).json({ error: 'Message Telegram source introuvable.' });
        return;
      }
      const stored = readStoredTelegramImage(msgRow.image_rel_path);
      if (!stored) {
        res.status(404).json({ error: 'Aucune image disponible sur ce message Telegram.' });
        return;
      }
      imgBuf = stored.buffer;
      imgMime = stored.mimeType;
    }

    if (!imgBuf) {
      res.status(400).json({ error: 'Importez une capture image ou sélectionnez un message avec image.' });
      return;
    }

    try {
      const settings = getTelegramSettings(ownerId);
      const analyzed = await analyzeTelegramContentWithSettings({
        ownerId,
        channelId,
        rawText: caption,
        imageBuffer: imgBuf,
        imageMimeType: imgMime,
        masterLot: settings.default_lot,
        tpMode: settings.default_tp_mode,
        autoTpRrRatio: settings.auto_tp_rr_ratio ?? 2.0,
        maxTpCount: settings.max_tp_count ?? 0,
        forceAi: true,
        isTester: true,
      });

      res.json({
        ok: true,
        parse_source: analyzed.parseSource,
        parsed: { ...analyzed.parsed, planned_orders: analyzed.plannedOrders },
        validationError: analyzed.validationError,
        applied_example_ids: analyzed.parsed.visual_example_ids || [],
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Erreur lors du test Vision.',
      });
    }
  }
);

app.post(
  '/api/telegram/visual-examples',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const editId = req.body?.id ? Number(req.body.id) : null;
    const sourceMessageId = req.body?.source_message_id ? Number(req.body.source_message_id) : null;
    const rawChannelId = req.body?.channel_id;
    const channelId =
      rawChannelId !== undefined && rawChannelId !== null && rawChannelId !== ''
        ? Number(rawChannelId)
        : null;

    if (channelId !== null) {
      const ch = db
        .prepare('SELECT id FROM telegram_channels WHERE id = ? AND owner_user_id = ? LIMIT 1')
        .get(channelId, ownerId);
      if (!ch) {
        res.status(400).json({ error: 'Canal Telegram sélectionné introuvable.' });
        return;
      }
    }

    const rawKind = String(req.body?.image_kind || 'chart').trim().toLowerCase();
    const imageKind: TelegramVisualExampleKind =
      rawKind === 'text_card' || rawKind === 'non_signal' ? rawKind : 'chart';
    const captionSample = String(req.body?.caption_sample || '').trim().slice(0, 1500);
    const visualNotes = String(req.body?.visual_notes || '').trim().slice(0, 500);
    const enabled = req.body?.enabled === false ? 0 : 1;
    const afterSave = String(req.body?.after_save || 'none');

    let expectedSignal: TelegramParsedSignal;
    try {
      expectedSignal = normalizeManualVisualExpectedSignal({
        imageKind,
        input: (req.body?.expected_signal || {}) as Record<string, unknown>,
        visualNotes,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Champs du signal invalides.' });
      return;
    }

    let imageRelPath = '';
    let imageSha256 = '';

    const imageBase64 = typeof req.body?.image_base64 === 'string' ? req.body.image_base64 : '';
    if (imageBase64.trim().length > 0) {
      try {
        const uploaded = parseUploadedTelegramImageBase64(imageBase64);
        const saved = saveTelegramMessageImageFile(ownerId, uploaded.buffer, uploaded.ext);
        imageRelPath = saved.relPath;
        imageSha256 = saved.sha256;
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Image invalide.' });
        return;
      }
    } else if (sourceMessageId) {
      const msgRow = db
        .prepare('SELECT * FROM telegram_messages WHERE id = ? AND owner_user_id = ? LIMIT 1')
        .get(sourceMessageId, ownerId) as Record<string, unknown> | undefined;
      if (!msgRow) {
        res.status(404).json({ error: 'Message Telegram source introuvable.' });
        return;
      }
      const stored = readStoredTelegramImage(String(msgRow.image_rel_path || ''));
      if (!stored) {
        res.status(400).json({ error: 'Ce message Telegram ne contient pas de capture image lisible.' });
        return;
      }
      const detected = detectImageBufferType(stored.buffer);
      const saved = saveTelegramMessageImageFile(ownerId, stored.buffer, detected?.ext || 'jpg');
      imageRelPath = saved.relPath;
      imageSha256 = saved.sha256;
    } else if (editId) {
      const existing = db
        .prepare('SELECT * FROM telegram_visual_examples WHERE id = ? LIMIT 1')
        .get(editId) as Record<string, unknown> | undefined;
      if (!existing || (req.user!.role !== 'super_admin' && Number(existing.owner_user_id) !== ownerId)) {
        res.status(404).json({ error: 'Exemple visuel à modifier introuvable.' });
        return;
      }
      imageRelPath = String(existing.image_rel_path || '');
      imageSha256 = String(existing.image_sha256 || '');
    }

    if (!imageRelPath) {
      res.status(400).json({ error: 'Veuillez importer une capture image pour entraîner l’Agent IA.' });
      return;
    }

    let exampleId = editId;
    if (editId) {
      db.prepare(
        `UPDATE telegram_visual_examples
         SET channel_id = ?, image_kind = ?, image_sha256 = ?, image_rel_path = ?,
             caption_sample = ?, expected_json = ?, visual_notes = ?, enabled = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        channelId,
        imageKind,
        imageSha256,
        imageRelPath,
        captionSample,
        JSON.stringify(expectedSignal),
        visualNotes,
        enabled,
        editId
      );
    } else {
      const info = db
        .prepare(
          `INSERT INTO telegram_visual_examples (
            owner_user_id, created_by_name, channel_id, source_message_id,
            image_kind, image_sha256, image_rel_path, caption_sample,
            expected_json, visual_notes, enabled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          ownerId,
          req.user?.name || 'Trader Maître',
          channelId,
          sourceMessageId,
          imageKind,
          imageSha256,
          imageRelPath,
          captionSample,
          JSON.stringify(expectedSignal),
          visualNotes,
          enabled
        );
      exampleId = Number(info.lastInsertRowid);
    }

    let updatedMessage: Record<string, unknown> | undefined;
    if (sourceMessageId && afterSave === 'reparse') {
      const msgRow = db
        .prepare('SELECT * FROM telegram_messages WHERE id = ? AND owner_user_id = ?')
        .get(sourceMessageId, ownerId) as Record<string, unknown> | undefined;
      if (msgRow) {
        const channelRow = msgRow.channel_id
          ? (db
              .prepare('SELECT * FROM telegram_channels WHERE id = ? AND owner_user_id = ?')
              .get(msgRow.channel_id, ownerId) as Record<string, unknown> | undefined) ?? null
          : null;
        try {
          const { resolvedMasterLot, resolvedTpMode, resolvedAutoTpRrRatio, resolvedMaxTpCount } =
            resolveTelegramChannelExecutionParams({ ownerId, channel: channelRow });
          const storedImg = readStoredTelegramImage(String(msgRow.image_rel_path || ''));
          const rawText = String(msgRow.raw_text || '');
          const cleanText =
            storedImg && (rawText === '[Signal par image Telegram]' || rawText === '[Signal par capture d’écran MT5]')
              ? ''
              : rawText;
          if (storedImg) {
            const analyzed = await analyzeTelegramContentWithSettings({
              ownerId,
              channelId: msgRow.channel_id ? Number(msgRow.channel_id) : null,
              rawText: cleanText,
              imageBuffer: storedImg.buffer,
              imageMimeType: storedImg.mimeType,
              masterLot: resolvedMasterLot,
              tpMode: resolvedTpMode,
              autoTpRrRatio: resolvedAutoTpRrRatio,
              maxTpCount: resolvedMaxTpCount,
              forceAi: true,
            });
            if (!analyzed.parsed.is_valid_signal) {
              db.prepare(
                "UPDATE telegram_messages SET status = 'IGNORED_NON_SIGNAL', parse_source = ?, parsed_json = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?"
              ).run(
                analyzed.parseSource,
                JSON.stringify(analyzed.parsed),
                analyzed.parsed.rejection_reason || 'Non reconnu comme signal.',
                sourceMessageId
              );
            } else {
              createSignalsFromTelegramMessage({
                ownerId,
                messageId: sourceMessageId,
                channel: channelRow,
                parsed: analyzed.parsed,
                actorName: req.user?.name || 'Entraînement Vision',
                parseSource: analyzed.parseSource,
                learnedFormatId: analyzed.learnedFormatId,
                forceExecutionMode: 'manual',
              });
            }
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Erreur réanalyse Vision.';
          db.prepare(
            "UPDATE telegram_messages SET status = 'AI_ERROR', error_message = ?, updated_at = datetime('now') WHERE id = ?"
          ).run(errMsg.slice(0, 300), sourceMessageId);
        }
        updatedMessage = db
          .prepare('SELECT * FROM telegram_messages WHERE id = ?')
          .get(sourceMessageId) as Record<string, unknown> | undefined;
      }
    } else if (sourceMessageId && afterSave === 'apply_corrected') {
      const msgRow = db
        .prepare('SELECT * FROM telegram_messages WHERE id = ? AND owner_user_id = ?')
        .get(sourceMessageId, ownerId) as Record<string, unknown> | undefined;
      if (msgRow) {
        const channelRow = msgRow.channel_id
          ? (db
              .prepare('SELECT * FROM telegram_channels WHERE id = ? AND owner_user_id = ?')
              .get(msgRow.channel_id, ownerId) as Record<string, unknown> | undefined) ?? null
          : null;
        if (!expectedSignal.is_valid_signal) {
          db.prepare(
            "UPDATE telegram_messages SET status = 'IGNORED_NON_SIGNAL', parsed_json = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?"
          ).run(
            JSON.stringify(expectedSignal),
            expectedSignal.rejection_reason || 'Classé hors-signal par correction manuelle.',
            sourceMessageId
          );
        } else {
          createSignalsFromTelegramMessage({
            ownerId,
            messageId: sourceMessageId,
            channel: channelRow,
            parsed: expectedSignal,
            actorName: req.user?.name || 'Correction Visuelle',
            parseSource: 'gemini_vision',
            learnedFormatId: null,
            forceExecutionMode: 'manual',
          });
        }
        updatedMessage = db
          .prepare('SELECT * FROM telegram_messages WHERE id = ?')
          .get(sourceMessageId) as Record<string, unknown> | undefined;
      }
    }

    const savedRow = db
      .prepare(
        `SELECT ve.*,
                COALESCE(NULLIF(ve.created_by_name, ''), u.name, 'Trader Maître') AS creator_name,
                tc.label AS channel_label,
                tc.channel_identifier AS channel_identifier
         FROM telegram_visual_examples ve
         LEFT JOIN users u ON u.id = ve.owner_user_id
         LEFT JOIN telegram_channels tc ON tc.id = ve.channel_id
         WHERE ve.id = ? LIMIT 1`
      )
      .get(exampleId) as Record<string, unknown>;

    addLog({
      ownerUserId: ownerId,
      level: 'SUCCESS',
      category: 'TELEGRAM',
      actor: req.user?.name || 'Entraînement Vision',
      message: `Exemple visuel #${exampleId} (${
        imageKind === 'non_signal'
          ? 'Contre-exemple hors-signal'
          : `${expectedSignal.symbol} ${expectedSignal.action}`
      }) ${editId ? 'mis à jour' : 'enregistré'} pour l’Agent IA Vision`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot();

    res.json({
      ok: true,
      example: serializeTelegramVisualExample(savedRow),
      ...(updatedMessage ? { message: serializeTelegramMessage(updatedMessage) } : {}),
    });
  }
);

app.patch(
  '/api/telegram/visual-examples/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const exampleId = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM telegram_visual_examples WHERE id = ? LIMIT 1')
      .get(exampleId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Exemple visuel introuvable.' });
      return;
    }
    if (
      req.user!.role !== 'super_admin' &&
      existing.owner_user_id !== null &&
      Number(existing.owner_user_id) !== ownerId
    ) {
      res.status(403).json({ error: 'Accès non autorisé à cet exemple visuel.' });
      return;
    }

    const nextEnabled =
      req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : Number(existing.enabled ?? 1);
    const nextNotes =
      req.body?.visual_notes !== undefined
        ? String(req.body.visual_notes || '').trim().slice(0, 500)
        : String(existing.visual_notes || '');

    db.prepare(
      "UPDATE telegram_visual_examples SET enabled = ?, visual_notes = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(nextEnabled, nextNotes, exampleId);

    const updatedRow = db
      .prepare(
        `SELECT ve.*,
                COALESCE(NULLIF(ve.created_by_name, ''), u.name, 'Trader Maître') AS creator_name,
                tc.label AS channel_label,
                tc.channel_identifier AS channel_identifier
         FROM telegram_visual_examples ve
         LEFT JOIN users u ON u.id = ve.owner_user_id
         LEFT JOIN telegram_channels tc ON tc.id = ve.channel_id
         WHERE ve.id = ? LIMIT 1`
      )
      .get(exampleId) as Record<string, unknown>;

    scheduleLocalConfigSync(Number(existing.owner_user_id || ownerId), { actorName: req.user?.name });
    broadcastSnapshot();
    res.json({ ok: true, example: serializeTelegramVisualExample(updatedRow) });
  }
);

app.delete(
  '/api/telegram/visual-examples/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const exampleId = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM telegram_visual_examples WHERE id = ? LIMIT 1')
      .get(exampleId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Exemple visuel introuvable.' });
      return;
    }
    if (req.user!.role !== 'super_admin' && Number(existing.owner_user_id) !== ownerId) {
      res.status(403).json({ error: 'Accès non autorisé pour supprimer cet exemple visuel.' });
      return;
    }

    db.prepare('DELETE FROM telegram_visual_examples WHERE id = ?').run(exampleId);

    const relPath = String(existing.image_rel_path || '').trim();
    if (relPath) {
      const stillUsedInVe = db
        .prepare('SELECT COUNT(*) as c FROM telegram_visual_examples WHERE image_rel_path = ?')
        .get(relPath) as { c: number };
      const stillUsedInMsg = db
        .prepare('SELECT COUNT(*) as c FROM telegram_messages WHERE image_rel_path = ?')
        .get(relPath) as { c: number };
      if (stillUsedInVe.c === 0 && stillUsedInMsg.c === 0) {
        const mediaDir = getTelegramMediaDir();
        const resolved = path.resolve(mediaDir, path.basename(relPath));
        if (resolved.startsWith(mediaDir + path.sep) && fs.existsSync(resolved)) {
          try {
            fs.unlinkSync(resolved);
          } catch {
            // ignore cleanup error
          }
        }
      }
    }

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'TELEGRAM',
      actor: req.user?.name || 'Entraînement Vision',
      message: `Exemple visuel #${exampleId} supprimé`,
    });

    scheduleLocalConfigSync(Number(existing.owner_user_id || ownerId), { actorName: req.user?.name });
    broadcastSnapshot();
    res.json({ ok: true });
  }
);

app.post(
  '/api/telegram/test-bot',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const row = getOrCreateTelegramSettingsRow(ownerId);
    const rawInput = typeof req.body?.bot_token === 'string' ? req.body.bot_token.trim() : '';
    const tokenToTest =
      rawInput ||
      (row.bot_token_enc ? decryptCredential(String(row.bot_token_enc)) || '' : '');

    if (!tokenToTest) {
      res.status(400).json({
        error:
          'Aucun jeton Bot Telegram saisi ou déchiffrable. Saisissez votre jeton @BotFather pour le tester (non requis pour les canaux publics @nom).',
      });
      return;
    }

    try {
      const bot = await testTelegramBotToken(tokenToTest);
      const botUsername = bot.username || bot.firstName;
      if (rawInput) {
        const enc = encryptCredential(rawInput);
        const prefix = `${rawInput.slice(0, 10)}••••`;
        db.prepare(
          "UPDATE telegram_settings SET bot_token_enc = ?, bot_token_prefix = ?, bot_username = ?, updated_at = datetime('now') WHERE owner_user_id = ?"
        ).run(enc, prefix, botUsername, ownerId);
      } else {
        db.prepare(
          "UPDATE telegram_settings SET bot_username = ?, updated_at = datetime('now') WHERE owner_user_id = ?"
        ).run(botUsername, ownerId);
      }

      const settings = getTelegramSettings(ownerId);
      scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
      broadcastSnapshot(ownerId);
      res.json({
        ok: true,
        bot,
        settings,
        message: `Mon Bot Telegram connecté : ${botUsername}`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Échec de connexion à Mon Bot Telegram.',
      });
    }
  }
);

app.post(
  '/api/telegram/test-gemini',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (_req: AuthedRequest, res) => {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(400).json({
        error:
          'Clé GEMINI_API_KEY manquante côté serveur. Configurez-la dans Settings > Secrets puis redémarrez.',
      });
      return;
    }
    try {
      const result = await testGeminiConnection();
      res.json({
        ok: true,
        model: result.model,
        reply: result.reply,
        message: `Agent IA Gemini opérationnel (${result.model}).`,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Erreur lors du test Gemini AI.',
      });
    }
  }
);

app.post(
  '/api/telegram/test-byok',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const row = getOrCreateTelegramSettingsRow(ownerId);
    const settings = serializeTelegramSettings(row);
    const reqProvider = String(req.body?.byok_provider || settings.byok_provider || 'gemini');
    const provider: TelegramByokProvider =
      reqProvider === 'openai' ||
      reqProvider === 'groq' ||
      reqProvider === 'openrouter' ||
      reqProvider === 'openai_compatible'
        ? reqProvider
        : 'gemini';

    const rawInputKey = typeof req.body?.byok_api_key === 'string' ? req.body.byok_api_key.trim() : '';
    const savedKey = row.byok_api_key_enc ? decryptCredential(String(row.byok_api_key_enc)) || '' : '';
    const serverGeminiFallback =
      !rawInputKey && !savedKey && provider === 'gemini' ? process.env.GEMINI_API_KEY?.trim() || '' : '';
    const effectiveKey = rawInputKey || savedKey || serverGeminiFallback;

    if (!effectiveKey) {
      res.status(400).json({
        error: `Aucune clé API BYOK renseignée pour ${provider.toUpperCase()}. Saisissez votre clé puis réessayez.`,
      });
      return;
    }

    const model =
      typeof req.body?.byok_model === 'string' && req.body.byok_model.trim()
        ? req.body.byok_model.trim()
        : settings.byok_model || DEFAULT_BYOK_MODELS[provider];
    const baseUrl =
      typeof req.body?.byok_base_url === 'string' && req.body.byok_base_url.trim()
        ? req.body.byok_base_url.trim()
        : settings.byok_base_url || DEFAULT_BYOK_BASE_URLS[provider];

    try {
      const result = await testByokConnection({
        provider,
        apiKey: effectiveKey,
        model,
        baseUrl,
      });
      res.json({
        ok: true,
        ...result,
        message: `Clé BYOK (${result.provider.toUpperCase()} · ${result.model}) opérationnelle.`,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Erreur lors du test de la clé BYOK.',
      });
    }
  }
);

app.post(
  '/api/telegram/personal/send-code',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const row = getOrCreateTelegramSettingsRow(ownerId);
    const rawApiId = req.body?.api_id !== undefined && req.body?.api_id !== '' ? Number(req.body.api_id) : Number(row.personal_api_id || 0);
    const rawApiHash =
      typeof req.body?.api_hash === 'string' && req.body.api_hash.trim()
        ? req.body.api_hash.trim()
        : row.personal_api_hash_enc
          ? decryptCredential(String(row.personal_api_hash_enc)) || ''
          : '';
    const rawPhone =
      typeof req.body?.phone === 'string' && req.body.phone.trim()
        ? req.body.phone.trim()
        : String(row.personal_phone || '').trim();

    if (!Number.isInteger(rawApiId) || rawApiId <= 0) {
      res.status(400).json({ error: 'API ID Telegram requis (nombre entier issu de my.telegram.org).' });
      return;
    }
    if (!rawApiHash) {
      res.status(400).json({ error: 'API Hash Telegram requis (issu de my.telegram.org).' });
      return;
    }
    if (!rawPhone) {
      res.status(400).json({ error: 'Numéro de téléphone Telegram international requis (ex: +33612345678).' });
      return;
    }

    try {
      const result = await startPersonalTelegramLogin({
        ownerId,
        apiId: rawApiId,
        apiHash: rawApiHash,
        phoneNumber: rawPhone,
      });
      res.json({
        ok: true,
        isCodeViaApp: result.isCodeViaApp,
        phone: result.phone,
        message: result.isCodeViaApp
          ? `Code de vérification envoyé dans votre application Telegram (${result.phone}).`
          : `Code de vérification envoyé par SMS/Telegram au ${result.phone}.`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Échec d’envoi du code Telegram.',
      });
    }
  }
);

app.post(
  '/api/telegram/personal/verify-code',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    try {
      const result = await verifyPersonalTelegramLogin({ ownerId, code, password });
      if (result.status === 'needs_password') {
        res.json({
          ok: false,
          status: 'needs_password',
          hint: result.hint,
          message: 'Ce compte Telegram est protégé par un mot de passe 2FA. Veuillez le saisir ci-dessous.',
        });
        return;
      }

      const apiHashEnc = encryptCredential(result.apiHash);
      const sessionEnc = encryptCredential(result.sessionString);
      db.prepare(
        `UPDATE telegram_settings
         SET personal_api_id = ?, personal_api_hash_enc = ?, personal_phone = ?,
             personal_session_enc = ?, personal_username = ?, personal_connected = 1,
             updated_at = datetime('now')
         WHERE owner_user_id = ?`
      ).run(result.apiId, apiHashEnc, result.phone, sessionEnc, result.username, ownerId);

      addLog({
        ownerUserId: ownerId,
        level: 'SUCCESS',
        category: 'TELEGRAM',
        actor: req.user?.name || 'Trader Maître',
        message: `Compte Telegram personnel connecté (${result.username})`,
      });

      const settings = getTelegramSettings(ownerId);
      scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
      broadcastSnapshot(ownerId);
      res.json({
        ok: true,
        status: 'connected',
        settings,
        message: `Compte Telegram personnel connecté : ${result.username}`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Échec de vérification du code Telegram.',
      });
    }
  }
);

app.post(
  '/api/telegram/personal/disconnect',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    await disconnectPersonalTelegramClient(ownerId);
    db.prepare(
      `UPDATE telegram_settings
       SET personal_api_id = NULL, personal_api_hash_enc = '', personal_phone = '',
           personal_session_enc = '', personal_username = '', personal_connected = 0,
           updated_at = datetime('now')
       WHERE owner_user_id = ?`
    ).run(ownerId);

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'TELEGRAM',
      actor: req.user?.name || 'Trader Maître',
      message: 'Compte Telegram personnel déconnecté.',
    });

    const settings = getTelegramSettings(ownerId);
    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ ok: true, settings });
  }
);

app.get(
  '/api/telegram/personal/dialogs',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const row = getOrCreateTelegramSettingsRow(ownerId);
    const apiId = row.personal_api_id !== null && row.personal_api_id !== undefined ? Number(row.personal_api_id) : 0;
    const apiHash = row.personal_api_hash_enc ? decryptCredential(String(row.personal_api_hash_enc)) : null;
    const sessionStr = row.personal_session_enc ? decryptCredential(String(row.personal_session_enc)) : null;

    if (!row.personal_connected || !apiId || !apiHash || !sessionStr) {
      res.status(400).json({
        error: 'Connectez d’abord votre compte Telegram personnel (MTProto) pour lister vos canaux rejoints.',
      });
      return;
    }

    try {
      const dialogs = await listPersonalTelegramDialogs({
        ownerId,
        apiId,
        apiHash,
        sessionString: sessionStr,
      });
      res.json({ ok: true, dialogs });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible de lister les canaux Telegram du compte personnel.',
      });
    }
  }
);

app.put(
  '/api/telegram/settings',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const row = getOrCreateTelegramSettingsRow(ownerId);
    const {
      telegram_enabled,
      bot_token,
      clear_bot_token,
      global_execution_mode,
      default_lot,
      default_tp_mode,
      auto_tp_rr_ratio,
      max_tp_count,
      auto_close_pending_on_last_tp,
      polling_interval_sec,
      parsing_priority,
      byok_provider,
      byok_api_key,
      clear_byok_key,
      byok_model,
      byok_base_url,
    } = req.body ?? {};

    const nextEnabled =
      telegram_enabled !== undefined ? (telegram_enabled ? 1 : 0) : Number(row.telegram_enabled || 0);
    const nextExecMode =
      global_execution_mode === 'auto' || global_execution_mode === 'manual'
        ? global_execution_mode
        : String(row.global_execution_mode || 'manual');
    const nextLot =
      default_lot !== undefined && Number(default_lot) >= 0.01
        ? Number(Number(default_lot).toFixed(2))
        : Number(row.default_lot || 0.1);
    const nextTpMode =
      default_tp_mode === 'split_lot' ||
      default_tp_mode === 'full_lot' ||
      default_tp_mode === 'partial_close'
        ? default_tp_mode
        : String(row.default_tp_mode || 'split_lot');
    const existingRr = Number(row.auto_tp_rr_ratio ?? 2.0);
    const nextAutoTpRrRatio =
      auto_tp_rr_ratio !== undefined && Number.isFinite(Number(auto_tp_rr_ratio))
        ? Math.min(10, Math.max(0.5, Number(Number(auto_tp_rr_ratio).toFixed(2))))
        : Number.isFinite(existingRr)
          ? Math.min(10, Math.max(0.5, Number(existingRr.toFixed(2))))
          : 2.0;
    const existingMaxTp = Number(row.max_tp_count ?? 0);
    const nextMaxTpCount =
      max_tp_count !== undefined && Number.isFinite(Number(max_tp_count))
        ? Math.min(20, Math.max(0, Math.floor(Number(max_tp_count))))
        : Number.isFinite(existingMaxTp)
          ? Math.min(20, Math.max(0, Math.floor(existingMaxTp)))
          : 0;
    const existingAutoCloseLastTp =
      row.auto_close_pending_on_last_tp === undefined || row.auto_close_pending_on_last_tp === null
        ? 1
        : Number(row.auto_close_pending_on_last_tp)
          ? 1
          : 0;
    const nextAutoCloseLastTp =
      auto_close_pending_on_last_tp !== undefined
        ? auto_close_pending_on_last_tp
          ? 1
          : 0
        : existingAutoCloseLastTp;
    const nextInterval =
      polling_interval_sec !== undefined
        ? Math.min(300, Math.max(5, Math.round(Number(polling_interval_sec) || 15)))
        : Number(row.polling_interval_sec || 15);

    const existingPriority = String(row.parsing_priority || 'regex_smart_then_byok');
    const nextPriority: TelegramParsingPriority =
      parsing_priority === 'regex_smart_then_byok' ||
      parsing_priority === 'byok_then_regex' ||
      parsing_priority === 'regex_only' ||
      parsing_priority === 'byok_only'
        ? parsing_priority
        : existingPriority === 'byok_then_regex' ||
            existingPriority === 'regex_only' ||
            existingPriority === 'byok_only'
          ? existingPriority
          : 'regex_smart_then_byok';

    const existingByokProv = String(row.byok_provider || 'gemini');
    const nextByokProvider: TelegramByokProvider =
      byok_provider === 'gemini' ||
      byok_provider === 'openai' ||
      byok_provider === 'groq' ||
      byok_provider === 'openrouter' ||
      byok_provider === 'openai_compatible'
        ? byok_provider
        : existingByokProv === 'openai' ||
            existingByokProv === 'groq' ||
            existingByokProv === 'openrouter' ||
            existingByokProv === 'openai_compatible'
          ? existingByokProv
          : 'gemini';

    const nextByokModel =
      typeof byok_model === 'string'
        ? byok_model.trim().slice(0, 120)
        : String(row.byok_model || '');
    const nextByokBaseUrl =
      typeof byok_base_url === 'string'
        ? byok_base_url.trim().slice(0, 240)
        : String(row.byok_base_url || '');

    let nextByokKeyEnc = String(row.byok_api_key_enc || '');
    let nextByokKeyPrefix = String(row.byok_key_prefix || '');
    if (clear_byok_key) {
      nextByokKeyEnc = '';
      nextByokKeyPrefix = '';
    } else if (typeof byok_api_key === 'string' && byok_api_key.trim().length > 0) {
      const cleanByok = byok_api_key.trim();
      if (cleanByok.length < 8) {
        res.status(400).json({ error: 'Clé API BYOK trop courte ou invalide.' });
        return;
      }
      nextByokKeyEnc = encryptCredential(cleanByok);
      nextByokKeyPrefix =
        cleanByok.length > 10
          ? `${cleanByok.slice(0, 6)}••••${cleanByok.slice(-4)}`
          : `${cleanByok.slice(0, 4)}••••`;
    }

    let nextTokenEnc = String(row.bot_token_enc || '');
    let nextTokenPrefix = String(row.bot_token_prefix || '');
    let nextBotUsername = String(row.bot_username || '');

    if (clear_bot_token) {
      nextTokenEnc = '';
      nextTokenPrefix = '';
      nextBotUsername = '';
    } else if (typeof bot_token === 'string' && bot_token.trim().length > 0) {
      const cleanBotTok = bot_token.trim();
      if (!/^\d{6,15}:[A-Za-z0-9_-]{20,80}$/.test(cleanBotTok)) {
        res.status(400).json({
          error: 'Format de jeton Bot Telegram invalide (attendu : 123456789:ABC...).',
        });
        return;
      }
      nextTokenEnc = encryptCredential(cleanBotTok);
      nextTokenPrefix = `${cleanBotTok.slice(0, 10)}••••`;
      nextBotUsername = '';
    }

    db.prepare(
      `UPDATE telegram_settings
       SET telegram_enabled = ?, bot_token_enc = ?, bot_token_prefix = ?, bot_username = ?,
           global_execution_mode = ?, default_lot = ?, default_tp_mode = ?,
           auto_tp_rr_ratio = ?, max_tp_count = ?, auto_close_pending_on_last_tp = ?, polling_interval_sec = ?,
           ai_provider = ?, parsing_priority = ?, byok_provider = ?, byok_api_key_enc = ?,
           byok_key_prefix = ?, byok_model = ?, byok_base_url = ?,
           updated_at = datetime('now')
       WHERE owner_user_id = ?`
    ).run(
      nextEnabled,
      nextTokenEnc,
      nextTokenPrefix,
      nextBotUsername,
      nextExecMode,
      nextLot,
      nextTpMode,
      nextAutoTpRrRatio,
      nextMaxTpCount,
      nextAutoCloseLastTp,
      nextInterval,
      nextPriority === 'byok_only' || nextPriority === 'byok_then_regex' ? 'gemini' : 'local_parser',
      nextPriority,
      nextByokProvider,
      nextByokKeyEnc,
      nextByokKeyPrefix,
      nextByokModel,
      nextByokBaseUrl,
      ownerId
    );

    const priorityLabel =
      nextPriority === 'regex_smart_then_byok'
        ? 'Regex+Smart → BYOK'
        : nextPriority === 'byok_then_regex'
          ? 'BYOK → Regex+Smart'
          : nextPriority === 'regex_only'
            ? 'Regex+Smart uniquement'
            : 'BYOK uniquement';

    addLog({
      ownerUserId: ownerId,
      level: nextEnabled ? 'SUCCESS' : 'WARN',
      category: 'TELEGRAM',
      actor: req.user?.name || 'Trader Maître',
      message: `Module Telegram ${nextEnabled ? 'activé' : 'désactivé'} · Priorité ${priorityLabel} (${nextByokProvider.toUpperCase()}) · Mode ${nextExecMode === 'auto' ? 'Automatique' : 'Validation manuelle'} · Lot ${nextLot.toFixed(2)} · Max TP ${nextMaxTpCount === 0 ? 'Tous' : nextMaxTpCount} · Protection TP Final ${nextAutoCloseLastTp ? 'Activée' : 'Désactivée'}`,
    });

    if (nextAutoCloseLastTp) {
      evaluateTelegramPendingLastTpAutoClose(ownerId);
    }

    const settings = getTelegramSettings(ownerId);
    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ ok: true, settings });
  }
);

app.post(
  '/api/telegram/channels',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const {
      channel_identifier,
      label,
      source_mode = 'auto',
      signal_content_mode = 'both',
      execution_mode = 'inherit',
      tp_mode = 'inherit',
      max_tp_count = null,
      auto_close_pending_on_last_tp = 'inherit',
      master_lot = null,
      target_account_ids = [],
      enabled = true,
    } = req.body ?? {};

    const norm = normalizeChannelIdentifier(String(channel_identifier || ''));
    if (!norm) {
      res.status(400).json({
        error: 'Identifiant Telegram invalide. Utilisez @nomcanal (ex: @gold_signals) ou un ID numérique (-100...).',
      });
      return;
    }

    const exists = db
      .prepare('SELECT id FROM telegram_channels WHERE owner_user_id = ? AND normalized_identifier = ?')
      .get(ownerId, norm.normalizedIdentifier);
    if (exists) {
      res.status(409).json({ error: `Le canal ${norm.displayIdentifier} est déjà suivi.` });
      return;
    }

    if (norm.channelType === 'id' && source_mode === 'public_web') {
      res.status(400).json({
        error: 'Un canal identifié par ID numérique (-100...) nécessite votre Compte Telegram Personnel (MTProto) ou Mon Bot Telegram.',
      });
      return;
    }

    const validSource =
      source_mode === 'personal_account' ||
      source_mode === 'bot_api' ||
      source_mode === 'public_web' ||
      source_mode === 'auto'
        ? norm.channelType === 'id' && source_mode === 'public_web'
          ? 'bot_api'
          : source_mode
        : norm.channelType === 'id'
          ? 'auto'
          : 'auto';

    const validSignalContent: TelegramSignalContentMode =
      signal_content_mode === 'text' || signal_content_mode === 'image' || signal_content_mode === 'both'
        ? signal_content_mode
        : 'both';
    const validExec =
      execution_mode === 'auto' || execution_mode === 'manual' ? execution_mode : 'inherit';
    const validTp =
      tp_mode === 'split_lot' || tp_mode === 'full_lot' || tp_mode === 'partial_close'
        ? tp_mode
        : 'inherit';
    const cleanMaxTp =
      max_tp_count !== null &&
      max_tp_count !== undefined &&
      max_tp_count !== '' &&
      Number.isFinite(Number(max_tp_count))
        ? Math.min(20, Math.max(0, Math.floor(Number(max_tp_count))))
        : null;
    const validLastTpPolicy: TelegramChannelLastTpPolicy =
      auto_close_pending_on_last_tp === 'enabled' || auto_close_pending_on_last_tp === 'disabled'
        ? auto_close_pending_on_last_tp
        : 'inherit';
    const cleanLot =
      master_lot !== null && master_lot !== '' && Number(master_lot) >= 0.01
        ? Number(Number(master_lot).toFixed(2))
        : null;

    const cleanTargets = Array.isArray(target_account_ids)
      ? target_account_ids.map(Number).filter((n) => Number.isFinite(n))
      : [];

    const info = db
      .prepare(
        `INSERT INTO telegram_channels (
          owner_user_id, channel_identifier, normalized_identifier, channel_type,
          label, source_mode, signal_content_mode, enabled, execution_mode, tp_mode, max_tp_count, auto_close_pending_on_last_tp, master_lot, target_account_ids
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ownerId,
        norm.displayIdentifier,
        norm.normalizedIdentifier,
        norm.channelType,
        String(label || '').trim() || norm.displayIdentifier,
        validSource,
        validSignalContent,
        enabled ? 1 : 0,
        validExec,
        validTp,
        cleanMaxTp,
        validLastTpPolicy,
        cleanLot,
        JSON.stringify(cleanTargets)
      );

    const created = db
      .prepare('SELECT * FROM telegram_channels WHERE id = ?')
      .get(info.lastInsertRowid) as Record<string, unknown>;

    addLog({
      ownerUserId: ownerId,
      level: 'INFO',
      category: 'TELEGRAM',
      actor: req.user?.name || 'Trader Maître',
      message: `Canal Telegram ajouté : ${norm.displayIdentifier} (${validSource} · ${validSignalContent})`,
    });

    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.status(201).json({ channel: serializeTelegramChannel(created) });
  }
);

app.patch(
  '/api/telegram/channels/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const chId = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM telegram_channels WHERE id = ? AND owner_user_id = ?')
      .get(chId, ownerId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Canal Telegram introuvable.' });
      return;
    }

    const {
      label,
      source_mode,
      signal_content_mode,
      enabled,
      execution_mode,
      tp_mode,
      max_tp_count,
      auto_close_pending_on_last_tp,
      master_lot,
      target_account_ids,
    } = req.body ?? {};

    const nextLabel =
      label !== undefined && String(label).trim() ? String(label).trim().slice(0, 60) : String(existing.label);
    const nextSource =
      source_mode === 'auto' ||
      source_mode === 'public_web' ||
      source_mode === 'bot_api' ||
      source_mode === 'personal_account'
        ? source_mode
        : String(existing.source_mode);
    const nextSignalContent: TelegramSignalContentMode =
      signal_content_mode === 'text' || signal_content_mode === 'image' || signal_content_mode === 'both'
        ? signal_content_mode
        : getChannelSignalContentMode(existing);
    const nextEnabled = enabled !== undefined ? (enabled ? 1 : 0) : Number(existing.enabled);
    const nextExec =
      execution_mode === 'inherit' || execution_mode === 'auto' || execution_mode === 'manual'
        ? execution_mode
        : String(existing.execution_mode);
    const nextTp =
      tp_mode === 'inherit' ||
      tp_mode === 'split_lot' ||
      tp_mode === 'full_lot' ||
      tp_mode === 'partial_close'
        ? tp_mode
        : String(existing.tp_mode);
    const nextMaxTp =
      max_tp_count === undefined
        ? (existing.max_tp_count as number | null)
        : max_tp_count === null || max_tp_count === ''
          ? null
          : Number.isFinite(Number(max_tp_count))
            ? Math.min(20, Math.max(0, Math.floor(Number(max_tp_count))))
            : (existing.max_tp_count as number | null);
    const nextLastTpPolicy: TelegramChannelLastTpPolicy =
      auto_close_pending_on_last_tp === 'inherit' ||
      auto_close_pending_on_last_tp === 'enabled' ||
      auto_close_pending_on_last_tp === 'disabled'
        ? auto_close_pending_on_last_tp
        : existing.auto_close_pending_on_last_tp === 'enabled' ||
            existing.auto_close_pending_on_last_tp === 'disabled'
          ? (existing.auto_close_pending_on_last_tp as TelegramChannelLastTpPolicy)
          : 'inherit';
    const nextLot =
      master_lot === null || master_lot === ''
        ? null
        : master_lot !== undefined && Number(master_lot) >= 0.01
          ? Number(Number(master_lot).toFixed(2))
          : (existing.master_lot as number | null);
    const nextTargets = Array.isArray(target_account_ids)
      ? JSON.stringify(target_account_ids.map(Number).filter((n) => Number.isFinite(n)))
      : String(existing.target_account_ids || '[]');

    db.prepare(
      `UPDATE telegram_channels
       SET label = ?, source_mode = ?, signal_content_mode = ?, enabled = ?, execution_mode = ?, tp_mode = ?, max_tp_count = ?, auto_close_pending_on_last_tp = ?, master_lot = ?, target_account_ids = ?
       WHERE id = ? AND owner_user_id = ?`
    ).run(
      nextLabel,
      nextSource,
      nextSignalContent,
      nextEnabled,
      nextExec,
      nextTp,
      nextMaxTp,
      nextLastTpPolicy,
      nextLot,
      nextTargets,
      chId,
      ownerId
    );

    if (nextLastTpPolicy !== 'disabled') {
      evaluateTelegramPendingLastTpAutoClose(ownerId);
    }

    const updated = db.prepare('SELECT * FROM telegram_channels WHERE id = ?').get(chId) as Record<string, unknown>;
    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ channel: serializeTelegramChannel(updated) });
  }
);

app.delete(
  '/api/telegram/channels/:id',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const chId = Number(req.params.id);
    const info = db
      .prepare('DELETE FROM telegram_channels WHERE id = ? AND owner_user_id = ?')
      .run(chId, ownerId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Canal Telegram introuvable.' });
      return;
    }
    scheduleLocalConfigSync(ownerId, { actorName: req.user?.name });
    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

app.get(
  '/api/telegram/channels/:id/journal',
  requireAuth,
  requireActiveSubscription,
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const chId = Number(req.params.id);
    if (!Number.isFinite(chId) || chId <= 0) {
      res.status(400).json({ error: 'Identifiant de canal Telegram invalide.' });
      return;
    }
    const journal = getTelegramChannelJournal(ownerId, chId);
    if (!journal) {
      res.status(404).json({ error: 'Canal Telegram introuvable.' });
      return;
    }
    res.json(journal);
  }
);

app.post(
  '/api/telegram/sync',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const settings = getTelegramSettings(ownerId);
    if (!settings.telegram_enabled) {
      res.status(400).json({ error: 'Activez d’abord le module Telegram avant de synchroniser.' });
      return;
    }
    const channelId = req.body?.channel_id ? Number(req.body.channel_id) : undefined;
    const result = await syncOwnerTelegramChannels(ownerId, { channelId });
    broadcastSnapshot(ownerId);
    res.json({ ok: true, ...result });
  }
);

app.post(
  '/api/telegram/parse-test',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const {
      text,
      image_base64,
      channel_id,
      execute = false,
      force_ai = false,
      execution_mode,
      lot,
      tp_mode,
      max_tp_count,
    } = req.body ?? {};
    const overrideMaxTp =
      max_tp_count !== undefined && max_tp_count !== null && max_tp_count !== '' && Number.isFinite(Number(max_tp_count))
        ? Math.min(20, Math.max(0, Math.floor(Number(max_tp_count))))
        : undefined;
    const rawText = String(text || '').trim();

    let uploadedImg: { buffer: Buffer; mimeType: string; ext: string; sha256: string } | null = null;
    if (typeof image_base64 === 'string' && image_base64.trim().length > 0) {
      try {
        uploadedImg = parseUploadedTelegramImageBase64(image_base64);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Capture MT5 invalide.',
        });
        return;
      }
    }

    if (!uploadedImg && rawText.length < 6) {
      res.status(400).json({
        error: 'Veuillez saisir un message Telegram ou importer une capture MT5 à analyser.',
      });
      return;
    }

    const settings = getTelegramSettings(ownerId);
    if (execute && !settings.telegram_enabled) {
      res.status(400).json({
        error: 'Le module Telegram est désactivé. Activez-le pour envoyer des ordres vers Ordres Maîtres Répliqués.',
      });
      return;
    }

    const channel = channel_id
      ? (db
          .prepare('SELECT * FROM telegram_channels WHERE id = ? AND owner_user_id = ?')
          .get(Number(channel_id), ownerId) as Record<string, unknown> | undefined) ?? null
      : null;

    if (execute) {
      const ingestRes = await ingestTelegramMessage({
        ownerId,
        channel,
        channelLabel: channel ? String(channel.label || channel.channel_identifier) : 'Test Manuel',
        channelIdentifier: channel ? String(channel.channel_identifier) : '@manuel',
        externalMessageId: 0,
        rawText,
        imageBuffer: uploadedImg?.buffer ?? null,
        imageMimeType: uploadedImg?.mimeType,
        imageExt: uploadedImg?.ext,
        imageSha256: uploadedImg?.sha256,
        dateIso: new Date().toISOString(),
        actorName: req.user?.name || 'Test Telegram IA',
        skipAiIfTooOld: false,
        forceAi: Boolean(force_ai),
        isTester: true,
        bypassContentModeFilter: true,
        forceExecutionMode:
          execution_mode === 'auto' || execution_mode === 'manual' ? execution_mode : undefined,
        overrideLot: lot && Number(lot) >= 0.01 ? Number(lot) : undefined,
        overrideTpMode:
          tp_mode === 'split_lot' || tp_mode === 'full_lot' || tp_mode === 'partial_close'
            ? tp_mode
            : undefined,
        overrideMaxTpCount: overrideMaxTp,
      });
      const msgRow = db
        .prepare('SELECT * FROM telegram_messages WHERE id = ?')
        .get(ingestRes.messageId) as Record<string, unknown>;
      broadcastSnapshot();
      res.json({
        ok: true,
        executed: true,
        message: serializeTelegramMessage(msgRow),
        format_saved: Boolean(ingestRes.formatSaved),
        ...ingestRes,
      });
      return;
    }

    try {
      const { resolvedMasterLot, resolvedTpMode, resolvedAutoTpRrRatio, resolvedMaxTpCount } =
        resolveTelegramChannelExecutionParams({
          ownerId,
          channel,
          overrideLot: lot && Number(lot) >= 0.01 ? Number(lot) : undefined,
          overrideTpMode:
            tp_mode === 'split_lot' || tp_mode === 'full_lot' || tp_mode === 'partial_close'
              ? tp_mode
              : undefined,
          overrideMaxTpCount: overrideMaxTp,
        });

      const analyzed = await analyzeTelegramContentWithSettings({
        ownerId,
        channelId: channel ? Number(channel.id) : null,
        rawText,
        imageBuffer: uploadedImg?.buffer ?? null,
        imageMimeType: uploadedImg?.mimeType,
        masterLot: resolvedMasterLot,
        tpMode: resolvedTpMode,
        autoTpRrRatio: resolvedAutoTpRrRatio,
        maxTpCount: resolvedMaxTpCount,
        forceAi: Boolean(force_ai),
        isTester: true,
      });

      if (analyzed.formatSaved || analyzed.parseSource === 'learned_format') {
        broadcastSnapshot();
      }

      res.json({
        ok: true,
        executed: false,
        parsed: { ...analyzed.parsed, planned_orders: analyzed.plannedOrders },
        validationError: analyzed.validationError,
        parse_source: analyzed.parseSource,
        learned_format_id: analyzed.learnedFormatId,
        format_saved: analyzed.formatSaved,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Erreur lors de l’analyse du message.',
      });
    }
  }
);

// Protected Telegram message image viewer (Super Admin or owning account only)
app.get('/api/telegram/messages/:id/image', requireAuth, (req: AuthedRequest, res) => {
  const msgId = Number(req.params.id);
  const row = db
    .prepare('SELECT id, owner_user_id, image_rel_path FROM telegram_messages WHERE id = ? LIMIT 1')
    .get(msgId) as { id: number; owner_user_id: number; image_rel_path: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Message Telegram introuvable.' });
    return;
  }
  if (req.user!.role !== 'super_admin' && Number(row.owner_user_id) !== req.user!.id) {
    res.status(403).json({ error: 'Accès non autorisé à cette capture Telegram.' });
    return;
  }
  const stored = readStoredTelegramImage(row.image_rel_path);
  if (!stored) {
    res.status(404).json({ error: 'Aucune image enregistrée pour ce message Telegram.' });
    return;
  }

  res.setHeader('Content-Type', stored.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=120');
  res.send(stored.buffer);
});

app.post(
  '/api/telegram/messages/:id/reparse',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  async (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const msgId = Number(req.params.id);
    const forceAi = req.body?.force_ai !== false;
    const msgRow = db
      .prepare('SELECT * FROM telegram_messages WHERE id = ? AND owner_user_id = ?')
      .get(msgId, ownerId) as Record<string, unknown> | undefined;
    if (!msgRow) {
      res.status(404).json({ error: 'Message Telegram introuvable.' });
      return;
    }

    const channel = msgRow.channel_id
      ? (db
          .prepare('SELECT * FROM telegram_channels WHERE id = ? AND owner_user_id = ?')
          .get(msgRow.channel_id, ownerId) as Record<string, unknown> | undefined) ?? null
      : null;

    try {
      const { resolvedMasterLot, resolvedTpMode, resolvedAutoTpRrRatio, resolvedMaxTpCount } =
        resolveTelegramChannelExecutionParams({
          ownerId,
          channel,
        });

      const storedImg = readStoredTelegramImage(String(msgRow.image_rel_path || ''));
      const rawText = String(msgRow.raw_text || '');
      const cleanText =
        storedImg && (rawText === '[Signal par image Telegram]' || rawText === '[Signal par capture d’écran MT5]')
          ? ''
          : rawText;

      const analyzed = await analyzeTelegramContentWithSettings({
        ownerId,
        channelId: msgRow.channel_id ? Number(msgRow.channel_id) : null,
        rawText: cleanText,
        imageBuffer: storedImg?.buffer ?? null,
        imageMimeType: storedImg?.mimeType,
        masterLot: resolvedMasterLot,
        tpMode: resolvedTpMode,
        autoTpRrRatio: resolvedAutoTpRrRatio,
        maxTpCount: resolvedMaxTpCount,
        forceAi,
      });

      const { parsed, parseSource, learnedFormatId } = analyzed;

      if (!parsed.is_valid_signal) {
        db.prepare(
          "UPDATE telegram_messages SET status = 'IGNORED_NON_SIGNAL', parse_source = ?, learned_format_id = ?, parsed_json = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(
          parseSource,
          learnedFormatId,
          JSON.stringify(parsed),
          parsed.rejection_reason || 'Non reconnu comme signal.',
          msgId
        );
      } else {
        createSignalsFromTelegramMessage({
          ownerId,
          messageId: msgId,
          channel,
          parsed,
          actorName: req.user?.name || 'Réanalyse IA',
          parseSource,
          learnedFormatId,
          forceExecutionMode: 'manual',
        });
      }
      const updated = db.prepare('SELECT * FROM telegram_messages WHERE id = ?').get(msgId) as Record<string, unknown>;
      broadcastSnapshot();
      res.json({ ok: true, message: serializeTelegramMessage(updated) });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Erreur d’analyse IA.';
      db.prepare(
        "UPDATE telegram_messages SET status = 'AI_ERROR', parse_source = 'none', error_message = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(errMsg.slice(0, 300), msgId);
      res.status(502).json({ error: errMsg });
    }
  }
);

app.post(
  '/api/telegram/messages/:id/approve',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const msgId = Number(req.params.id);
    const msgRow = db
      .prepare('SELECT * FROM telegram_messages WHERE id = ? AND owner_user_id = ?')
      .get(msgId, ownerId) as Record<string, unknown> | undefined;
    if (!msgRow) {
      res.status(404).json({ error: 'Message Telegram introuvable.' });
      return;
    }

    const settings = getTelegramSettings(ownerId);
    if (!settings.telegram_enabled) {
      res.status(400).json({ error: 'Le module Telegram est désactivé.' });
      return;
    }

    const enabledMaster = db
      .prepare(
        "SELECT id FROM mt5_accounts WHERE role = 'master' AND owner_user_id = ? AND telegram_enabled = 1 ORDER BY id ASC LIMIT 1"
      )
      .get(ownerId) as { id: number } | undefined;
    if (!enabledMaster) {
      res.status(400).json({
        error: 'L’utilisation de Telegram est désactivée sur votre compte Maître MT5 (Menu Comptes MT5).',
      });
      return;
    }

    const pendingSigs = db
      .prepare(
        "SELECT * FROM signals WHERE telegram_message_id = ? AND owner_user_id = ? AND status = 'PENDING_VALIDATION'"
      )
      .all(msgId, ownerId) as Record<string, unknown>[];

    if (pendingSigs.length === 0) {
      // Check if message had parsed_data and no signals yet (e.g. previously ignored historical message)
      const parsed = msgRow.parsed_json
        ? (JSON.parse(String(msgRow.parsed_json)) as import('./src/types.ts').TelegramParsedSignal)
        : null;
      if (!parsed || !parsed.is_valid_signal) {
        res.status(400).json({ error: 'Aucun ordre en attente de validation pour ce message.' });
        return;
      }
      const ch = msgRow.channel_id
        ? (db
            .prepare('SELECT * FROM telegram_channels WHERE id = ? AND owner_user_id = ?')
            .get(msgRow.channel_id, ownerId) as Record<string, unknown> | undefined) ?? null
        : null;
      const created = createSignalsFromTelegramMessage({
        ownerId,
        messageId: msgId,
        channel: ch,
        parsed,
        actorName: req.user?.name || 'Validation Telegram',
        parseSource: (msgRow.parse_source as TelegramParseSource) || 'gemini',
        learnedFormatId:
          msgRow.learned_format_id !== null && msgRow.learned_format_id !== undefined
            ? Number(msgRow.learned_format_id)
            : null,
        forceExecutionMode: 'auto',
      });
      broadcastSnapshot(ownerId);
      res.json({ ok: true, signalIds: created.signalIds });
      return;
    }

    const approvedIds: number[] = [];
    for (const s of pendingSigs) {
      const sid = Number(s.id);
      let targets: number[] = [];
      try {
        const arr = JSON.parse(String(s.target_account_ids || '[]'));
        if (Array.isArray(arr)) targets = arr.map(Number);
      } catch {
        targets = [];
      }
      targets = resolveTelegramTargetsForOwner(ownerId, targets);
      db.prepare(
        "UPDATE signals SET status = 'ACTIVE', target_account_ids = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(JSON.stringify(targets), sid);
      dispatchSignalToTargets(sid, targets, req.user?.name || 'Validation Telegram', 'WEB');
      approvedIds.push(sid);
    }

    db.prepare(
      "UPDATE telegram_messages SET status = 'VALID_EXECUTED', updated_at = datetime('now') WHERE id = ?"
    ).run(msgId);

    broadcastSnapshot(ownerId);
    res.json({ ok: true, approvedIds });
  }
);

app.post(
  '/api/telegram/messages/:id/reject',
  requireAuth,
  requireActiveSubscription,
  requireRoles('super_admin', 'master_trader'),
  (req: AuthedRequest, res) => {
    const ownerId = req.user!.id;
    const msgId = Number(req.params.id);
    const msgRow = db
      .prepare('SELECT * FROM telegram_messages WHERE id = ? AND owner_user_id = ?')
      .get(msgId, ownerId) as Record<string, unknown> | undefined;
    if (!msgRow) {
      res.status(404).json({ error: 'Message Telegram introuvable.' });
      return;
    }

    db.prepare(
      "UPDATE signals SET status = 'CANCELLED', updated_at = datetime('now') WHERE telegram_message_id = ? AND owner_user_id = ? AND status = 'PENDING_VALIDATION'"
    ).run(msgId, ownerId);

    db.prepare(
      "UPDATE telegram_messages SET status = 'REJECTED_MANUAL', updated_at = datetime('now') WHERE id = ? AND owner_user_id = ?"
    ).run(msgId, ownerId);

    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  }
);

app.post('/api/telegram/webhook/:secret', async (req, res) => {
  try {
    const secretParam = String(req.params.secret || '').trim();
    if (!secretParam || secretParam.length < 16) {
      res.status(401).json({ error: 'Secret webhook invalide.' });
      return;
    }

    const settingsRows = db
      .prepare("SELECT * FROM telegram_settings WHERE webhook_secret != ''")
      .all() as Record<string, unknown>[];

    const matchedRow = settingsRows.find((r) => {
      const s = String(r.webhook_secret || '');
      if (s.length !== secretParam.length) return false;
      return crypto.timingSafeEqual(Buffer.from(s), Buffer.from(secretParam));
    });

    if (!matchedRow) {
      res.status(401).json({ error: 'Webhook non autorisé.' });
      return;
    }

    const ownerId = Number(matchedRow.owner_user_id);
    if (!matchedRow.telegram_enabled) {
      res.json({ ok: true, skipped: 'telegram_disabled' });
      return;
    }

    const upd = (req.body ?? {}) as {
      channel_post?: Record<string, unknown>;
      edited_channel_post?: Record<string, unknown>;
      message?: Record<string, unknown>;
    };
    const post = upd.channel_post || upd.edited_channel_post || upd.message;
    if (!post) {
      res.json({ ok: true });
      return;
    }

    const text = String(post.text || post.caption || '').trim();
    const telegramFileId = extractBotPostMediaFileId(post);
    if (!text && !telegramFileId) {
      res.json({ ok: true });
      return;
    }

    const chat = (post.chat || {}) as { id?: number | string; username?: string };
    const chatId = chat.id !== undefined ? String(chat.id) : '';
    const chatUsername = chat.username ? `@${String(chat.username).toLowerCase()}` : '';

    const channels = db
      .prepare('SELECT * FROM telegram_channels WHERE owner_user_id = ? AND enabled = 1')
      .all(ownerId) as Record<string, unknown>[];
    const matchedChannel = channels.find((c) => {
      const norm = String(c.normalized_identifier);
      return (chatId && norm === chatId) || (chatUsername && norm === chatUsername);
    });

    if (!matchedChannel) {
      res.json({ ok: true, ignored: 'channel_not_tracked' });
      return;
    }

    const chMode = getChannelSignalContentMode(matchedChannel);
    if (chMode === 'text' && !text) {
      res.json({ ok: true, ignored: 'channel_text_only' });
      return;
    }
    if (chMode === 'image' && !telegramFileId) {
      res.json({ ok: true, ignored: 'channel_image_only' });
      return;
    }

    let downloadedImg: { buffer: Buffer; mimeType: string; ext: string } | null = null;
    if (telegramFileId && chMode !== 'text') {
      const botTokenEnc = String(matchedRow.bot_token_enc || '').trim();
      const botToken = botTokenEnc ? decryptCredential(botTokenEnc) : null;
      if (botToken) {
        try {
          downloadedImg = await downloadTelegramBotFile(botToken, telegramFileId);
        } catch (dlErr) {
          if (chMode === 'image' && !text) {
            res.status(400).json({
              error: dlErr instanceof Error ? dlErr.message : 'Erreur téléchargement image Telegram.',
            });
            return;
          }
        }
      } else if (chMode === 'image') {
        res.json({ ok: true, ignored: 'missing_bot_token_for_image' });
        return;
      }
    }

    const extId = Number(post.message_id || 0);
    const unixDate = Number(post.date || 0);
    const dateIso = unixDate > 0 ? new Date(unixDate * 1000).toISOString() : new Date().toISOString();

    await ingestTelegramMessage({
      ownerId,
      channel: matchedChannel,
      channelLabel: String(matchedChannel.label || matchedChannel.channel_identifier),
      channelIdentifier: String(matchedChannel.channel_identifier),
      externalMessageId: extId,
      rawText: text,
      imageBuffer: downloadedImg?.buffer ?? null,
      imageMimeType: downloadedImg?.mimeType,
      imageExt: downloadedImg?.ext,
      dateIso,
      actorName: 'Telegram Webhook',
      skipAiIfTooOld: false,
    });

    if (extId > 0) {
      db.prepare(
        "UPDATE telegram_channels SET last_external_message_id = MAX(last_external_message_id, ?), last_synced_at = datetime('now'), last_error = '' WHERE id = ?"
      ).run(extId, matchedChannel.id);
    }

    broadcastSnapshot(ownerId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur traitement webhook Telegram.',
    });
  }
});

setInterval(() => {
  const enabledRows = db
    .prepare('SELECT owner_user_id, polling_interval_sec FROM telegram_settings WHERE telegram_enabled = 1')
    .all() as Array<{ owner_user_id: number; polling_interval_sec: number }>;

  const now = Date.now();
  for (const row of enabledRows) {
    const ownerId = Number(row.owner_user_id);
    const intervalMs = Math.max(5, Number(row.polling_interval_sec || 15)) * 1000;
    const prev = lastTelegramPollAt.get(ownerId) || 0;
    if (now - prev < intervalMs) continue;
    lastTelegramPollAt.set(ownerId, now);
    void syncOwnerTelegramChannels(ownerId).catch(() => {
      // errors are recorded per-channel in telegram_channels.last_error
    });
  }
}, 5000);

// ================= REAL-TIME HEARTBEAT TIMEOUT MONITOR =================
setInterval(() => {
  const staleReal = db
    .prepare(
      `SELECT id, owner_user_id, label, login FROM mt5_accounts
       WHERE is_simulated = 0 AND mt5_open = 1 AND balance_synced = 1 AND datetime(last_heartbeat_at, '+20 seconds') < datetime('now')`
    )
    .all() as { id: number; owner_user_id: number | null; label: string; login: string }[];

  const affectedOwners = new Set<number>();
  if (staleReal.length > 0) {
    for (const s of staleReal) {
      db.prepare('UPDATE mt5_accounts SET mt5_open = 0 WHERE id = ?').run(s.id);
      if (s.owner_user_id) affectedOwners.add(s.owner_user_id);
      addTerminalError({
        ownerUserId: s.owner_user_id,
        accountId: s.id,
        code: 'MT5_TERMINAL_TIMEOUT',
        severity: 'critical',
        message: `Perte de heartbeat (>20s) sur le terminal MT5 « ${s.label} » (${s.login}). Gardez MT5 ouvert en permanence.`,
      });
      addLog({
        ownerUserId: s.owner_user_id,
        level: 'ERROR',
        category: 'BRIDGE',
        accountId: s.id,
        actor: 'Moniteur Heartbeat',
        message: `Terminal MT5 hors ligne (timeout > 20s) : ${s.label}`,
      });
    }
    for (const ownerId of affectedOwners) {
      evaluateGlobalFallbackBeAndTrailing(ownerId);
    }
  }

  const expiryOwners = evaluateGlobalPendingOrderExpirations();
  for (const ownerId of expiryOwners) {
    affectedOwners.add(ownerId);
  }

  for (const ownerId of affectedOwners) {
    broadcastSnapshot(ownerId);
  }
}, 5000);

// ================= REAL-TIME ONLINE MARKET QUOTES POLLER =================
async function fetchAllowlistedJson(rawUrl: string): Promise<unknown> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_MARKET_HOSTS.has(parsed.hostname)) {
    throw new Error('Hôte de cotation non autorisé.');
  }
  const resp = await fetch(parsed.toString(), {
    headers: { 'User-Agent': 'AccountManagerMAM/1.0' },
    signal: AbortSignal.timeout(3500),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

let quotesRefreshInFlight = false;
async function refreshOnlineMarketQuotes() {
  if (quotesRefreshInFlight) return;
  quotesRefreshInFlight = true;
  try {
    const nowIso = new Date().toISOString();
    let changed = false;

    const biquoteSyms = ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'XAUUSD', 'US30', 'BTCUSD'];
    const biquoteUrl = `https://biquote.io/api/latest?${biquoteSyms.map((s) => `symbols=${s}`).join('&')}`;

    const [biRes, nqRes, daxRes, btcRes] = await Promise.allSettled([
      fetchAllowlistedJson(biquoteUrl),
      fetchAllowlistedJson('https://query1.finance.yahoo.com/v8/finance/chart/NQ=F?interval=1m&range=1d'),
      fetchAllowlistedJson('https://query1.finance.yahoo.com/v8/finance/chart/%5EGDAXI?interval=1m&range=1d'),
      fetchAllowlistedJson('https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=BTCUSDT'),
    ]);

    if (biRes.status === 'fulfilled' && biRes.value && typeof biRes.value === 'object') {
      const data = biRes.value as Record<string, { bid?: unknown; ask?: unknown }>;
      for (const sym of biquoteSyms) {
        const tick = data[sym];
        const bid = Number(tick?.bid);
        const ask = Number(tick?.ask);
        if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
          const digits = getSymbolSpec(sym).digits;
          onlineMarketPrices[sym] = {
            bid: Number(bid.toFixed(digits)),
            ask: Number(ask.toFixed(digits)),
            updatedAt: nowIso,
            source: 'online',
          };
          changed = true;
        }
      }
    }

    const extractYahooPrice = (res: PromiseSettledResult<unknown>): number | null => {
      if (res.status !== 'fulfilled' || !res.value || typeof res.value !== 'object') return null;
      const chart = (res.value as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown } }> } }).chart;
      const p = Number(chart?.result?.[0]?.meta?.regularMarketPrice);
      return Number.isFinite(p) && p > 0 ? p : null;
    };

    const nqPrice = extractYahooPrice(nqRes);
    if (nqPrice !== null) {
      const spec = getSymbolSpec('NAS100');
      const halfSpread = (spec.spreadPips * spec.pipSize) / 2;
      onlineMarketPrices.NAS100 = {
        bid: Number((nqPrice - halfSpread).toFixed(spec.digits)),
        ask: Number((nqPrice + halfSpread).toFixed(spec.digits)),
        updatedAt: nowIso,
        source: 'online',
      };
      changed = true;
    }

    const daxPrice = extractYahooPrice(daxRes);
    if (daxPrice !== null) {
      const spec = getSymbolSpec('GER40');
      const halfSpread = (spec.spreadPips * spec.pipSize) / 2;
      onlineMarketPrices.GER40 = {
        bid: Number((daxPrice - halfSpread).toFixed(spec.digits)),
        ask: Number((daxPrice + halfSpread).toFixed(spec.digits)),
        updatedAt: nowIso,
        source: 'online',
      };
      changed = true;
    }

    if (btcRes.status === 'fulfilled' && btcRes.value && typeof btcRes.value === 'object') {
      const btc = btcRes.value as { bidPrice?: unknown; askPrice?: unknown };
      const bid = Number(btc.bidPrice);
      const ask = Number(btc.askPrice);
      if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
        onlineMarketPrices.BTCUSD = {
          bid: Number(bid.toFixed(2)),
          ask: Number(ask.toFixed(2)),
          updatedAt: nowIso,
          source: 'online',
        };
        changed = true;
      }
    }

    if (changed) {
      recalculateSimulatedTradesFromMarket();
      const beTrailOwners = evaluateMasterBeAndTrailing();
      const dailyLimitOwners = evaluateDailyProfitLimits();
      const dailyDdOwners = evaluateDailyDrawdownLimits();
      const globalFallbackOwners = evaluateGlobalFallbackBeAndTrailing();
      const autoClosedOwners = evaluateTelegramPendingLastTpAutoClose();
      const ownersToBroadcast = new Set<number>([
        ...beTrailOwners,
        ...dailyLimitOwners,
        ...dailyDdOwners,
        ...globalFallbackOwners,
        ...autoClosedOwners,
      ]);
      for (const ownerId of ownersToBroadcast) {
        broadcastSnapshot(ownerId);
      }
      broadcastMarketTicks();
    }
  } catch {
    // Keep last known prices on transient network failure
  } finally {
    quotesRefreshInFlight = false;
  }
}

function recalculateSimulatedTradesFromMarket() {
  const simTrades = db
    .prepare(
      `SELECT t.id, t.account_id, t.signal_id, t.symbol, t.order_type, t.lot, t.entry_price, t.sl, t.tp1, t.status,
              t.peak_price, t.peak_profit_pips, a.owner_user_id
       FROM trade_executions t
       JOIN mt5_accounts a ON a.id = t.account_id
       WHERE a.is_simulated = 1 AND t.status IN ('OPEN', 'PENDING')`
    )
    .all() as Array<{
    id: number;
    account_id: number;
    signal_id: number;
    symbol: string;
    order_type: OrderType;
    lot: number;
    entry_price: number;
    sl: number | null;
    tp1: number | null;
    status: string;
    peak_price: number | null;
    peak_profit_pips: number;
    owner_user_id: number | null;
  }>;

  if (simTrades.length === 0) return;

  const affectedAccounts = new Set<number>();
  const affectedOwners = new Set<number>();
  const touchedSignals = new Set<{ sid: number; ownerId: number }>();

  for (const tr of simTrades) {
    const cleanSym = tr.symbol.toUpperCase();
    const spec = getSymbolSpec(cleanSym);
    const quote = getEffectiveMarketPrices(tr.owner_user_id)[cleanSym];
    if (!quote) continue;

    const buy = isBuyDirection(tr.order_type);
    const markPrice = buy ? quote.bid : quote.ask;
    const entryTriggerPrice = buy ? quote.ask : quote.bid;

    if (tr.status === 'PENDING') {
      const shouldTrigger =
        (tr.order_type === 'BUY_LIMIT' && entryTriggerPrice <= tr.entry_price) ||
        (tr.order_type === 'SELL_LIMIT' && entryTriggerPrice >= tr.entry_price) ||
        (tr.order_type === 'BUY_STOP' && entryTriggerPrice >= tr.entry_price) ||
        (tr.order_type === 'SELL_STOP' && entryTriggerPrice <= tr.entry_price);

      if (shouldTrigger) {
        db.prepare(
          "UPDATE trade_executions SET status = 'OPEN', execution_verified = 1, current_price = ? WHERE id = ?"
        ).run(markPrice, tr.id);
        affectedAccounts.add(tr.account_id);
        if (tr.owner_user_id) affectedOwners.add(tr.owner_user_id);
      } else {
        db.prepare('UPDATE trade_executions SET current_price = ? WHERE id = ?').run(markPrice, tr.id);
      }
      continue;
    }

    const diffPips = (buy ? markPrice - tr.entry_price : tr.entry_price - markPrice) / spec.pipSize;
    const floatingProfit = Number((diffPips * spec.pipValuePerLot * tr.lot).toFixed(2));
    const prevPeakPips = Number(tr.peak_profit_pips || 0);
    const nextPeakPips = diffPips > prevPeakPips && diffPips > 0 ? Number(diffPips.toFixed(2)) : prevPeakPips;
    const nextPeakPrice =
      diffPips > prevPeakPips && diffPips > 0
        ? markPrice
        : tr.peak_price === null && diffPips > 0
          ? markPrice
          : tr.peak_price;

    const hitSl = tr.sl !== null && (buy ? markPrice <= tr.sl : markPrice >= tr.sl);
    const hitTp = tr.tp1 !== null && (buy ? markPrice >= tr.tp1 : markPrice <= tr.tp1);

    if (hitSl || hitTp) {
      db.prepare(
        "UPDATE trade_executions SET status = 'CLOSED', current_price = ?, profit = ?, peak_price = ?, peak_profit_pips = ?, closed_at = datetime('now') WHERE id = ?"
      ).run(markPrice, floatingProfit, nextPeakPrice, nextPeakPips, tr.id);
      affectedAccounts.add(tr.account_id);
      if (tr.owner_user_id) {
        affectedOwners.add(tr.owner_user_id);
        touchedSignals.add({ sid: tr.signal_id, ownerId: tr.owner_user_id });
      }
    } else {
      db.prepare(
        'UPDATE trade_executions SET current_price = ?, profit = ?, peak_price = ?, peak_profit_pips = ? WHERE id = ?'
      ).run(markPrice, floatingProfit, nextPeakPrice, nextPeakPips, tr.id);
      affectedAccounts.add(tr.account_id);
      if (tr.owner_user_id) affectedOwners.add(tr.owner_user_id);
    }
  }

  for (const item of touchedSignals) {
    syncParentSignalsStatus([item.sid], item.ownerId);
  }
  for (const accId of affectedAccounts) {
    recalculateAccountCounts(accId);
  }
  for (const ownerId of affectedOwners) {
    broadcastSnapshot(ownerId);
  }
}

refreshOnlineMarketQuotes();
setInterval(refreshOnlineMarketQuotes, 4000);

// ================= API GUARD & JSON ERROR HANDLER =================
app.use('/api', (req, res) => {
  res.status(404).json({
    error: `Route API introuvable (${req.method} ${req.originalUrl.split('?')[0]}).`,
  });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
  const errType = (err as { type?: unknown })?.type;
  let message = 'Erreur interne du serveur.';
  if (errType === 'entity.parse.failed') {
    message = 'Corps de requête JSON invalide.';
  } else if (errType === 'entity.too.large') {
    message = 'Requête trop volumineuse (limite 10 Mo dépassée).';
  } else if (err instanceof Error && err.message && status < 500) {
    message = err.message;
  }
  console.error(`[API ERROR] ${req.method} ${req.originalUrl}:`, err);
  res.status(status).json({ error: message });
});

// ================= FRONTEND SERVING (VITE / DIST) =================
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const frontendRoot = fs.existsSync(path.resolve(process.cwd(), 'frontend', 'vite.config.ts'))
      ? path.resolve(process.cwd(), 'frontend')
      : process.cwd();
    const vite = await createViteServer({
      root: frontendRoot,
      configFile: path.join(frontendRoot, 'vite.config.ts'),
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const candidateDirs = [
      path.resolve(process.cwd(), 'dist'),
      path.resolve(process.cwd(), 'frontend', 'dist'),
      path.resolve(process.cwd(), '..', 'frontend', 'dist'),
    ];
    const distDir = candidateDirs.find((d) => fs.existsSync(path.join(d, 'index.html')));
    if (distDir) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Align timeouts above Render reverse-proxy idle timeout to eliminate intermittent 502 Bad Gateway
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  process.on('uncaughtException', (err) => {
    console.error('[Process Guard] uncaughtException:', err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[Process Guard] unhandledRejection:', reason);
  });

  installSupabaseWriteInterceptor(db);

  let shuttingDown = false;
  const handleGracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopMysqlSyncScheduler();
    try {
      await flushSupabaseSyncNow();
      console.log(`[Persistence] Synchronisation Supabase vidée avant arrêt (${signal}).`);
    } catch (err) {
      console.error(`[Persistence] Échec flush Supabase (${signal}):`, err);
    }
    try {
      checkpointDatabase('TRUNCATE');
      console.log(`[Persistence] Checkpoint SQLite WAL effectué avant arrêt (${signal}).`);
    } catch {
      // Ignore shutdown checkpoint failure
    }
    process.exit(0);
  };
  process.once('SIGTERM', () => {
    void handleGracefulShutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void handleGracefulShutdown('SIGINT');
  });

  // Start listening immediately so Render health check succeeds quickly (prevents cold-start 502)
  server.listen(PORT, '0.0.0.0', () => {
    const lanInfo = getLocalLanInfo(PORT);
    console.log(`Account Manager MAM server listening on http://127.0.0.1:${PORT}`);
    if (lanInfo.lanUrls.length > 0) {
      console.log(`Réseau local (LAN) accessible sur : ${lanInfo.lanUrls.join(' | ')}`);
    }
  });

  // Hydrate Supabase PostgreSQL immediately after binding port; never overwrite existing Supabase rows
  await initializeSupabasePersistence(db);
  const supaState = getSupabaseSyncStatus();
  if (!supaState.configured || (!supaState.reachable && (supaState.tableCounts.users ?? 0) === 0)) {
    autoRestoreSnapshotsIfEmpty();
  }
  initLocalConfigSnapshots();
  startMysqlSyncScheduler();
}

startServer();
