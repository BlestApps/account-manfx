import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  getSymbolSpec,
  SYMBOL_SPECS,
  validateSignalPrices,
  type OrderType,
  type TpMode,
} from './shared/lotCalculator.ts';
import {
  buildCompactIpdaPayload,
  buildCompactIpdaTemplatePreview,
  extractIpdaMetadataFromText,
  hasIpdaTechnicalData,
  stripTelegramNoiseText,
} from './shared/ipdaFormatter.ts';
import type {
  MarketPrice,
  TelegramByokProvider,
  TelegramChartSetup,
  TelegramMediaKind,
  TelegramParsedSignal,
  TelegramPlannedOrderPreview,
  TelegramSignalFormatRules,
  TelegramVisualExampleKind,
} from './types.ts';

export interface TelegramVisionFewShotExample {
  id: number;
  channelId: number | null;
  channelLabel?: string;
  imageKind: TelegramVisualExampleKind;
  imageBase64: string;
  mimeType: string;
  captionSample?: string;
  expectedSignal: TelegramParsedSignal;
  visualNotes?: string;
}

export const MAX_TELEGRAM_IMAGE_BYTES = 5 * 1024 * 1024;

export function detectImageBufferType(buf: Buffer): { ext: string; mime: string } | null {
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
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export type SignalFormatRules = TelegramSignalFormatRules;

export interface LocalSignalExtractionResult {
  parsed: TelegramParsedSignal;
  rules: SignalFormatRules;
}

function escapeRegExp(str: string): string {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeKeywordList(items: unknown, maxItems = 8): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  for (const raw of items) {
    const clean = String(raw || '').trim();
    if (clean.length >= 2 && clean.length <= 32 && !out.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

const KNOWN_SYMBOL_TOKENS = [
  'XAU/USD',
  'XAUUSD',
  'XAUUSDm',
  'GOLD',
  'XAU',
  'XAG/USD',
  'XAGUSD',
  'SILVER',
  'XAG',
  'NAS100',
  'NASDAQ100',
  'NASDAQ',
  'USTEC',
  'US100',
  'US30',
  'DJ30',
  'DOWJONES',
  'DOW',
  'WS30',
  'SPX500',
  'SP500',
  'US500',
  'SPX',
  'GER40',
  'GER30',
  'DAX40',
  'DAX',
  'DE40',
  'USOIL',
  'UKOIL',
  'CRUDEOIL',
  'CRUDE',
  'BRENT',
  'WTI',
  'OIL',
  'BTC/USD',
  'BTCUSDT',
  'BTC/USDT',
  'BTCUSD',
  'BITCOIN',
  'BTC',
  'ETH/USD',
  'ETHUSDT',
  'ETH/USDT',
  'ETHUSD',
  'ETHEREUM',
  'ETH',
  'SOL/USD',
  'SOLUSDT',
  'SOL/USDT',
  'SOLUSD',
  'SOL',
  ...Object.keys(SYMBOL_SPECS),
];

const FX_CCYS = '(?:EUR|GBP|USD|JPY|CHF|CAD|AUD|NZD)';
const FX_PAIR_REGEX = new RegExp(`\\b(${FX_CCYS})\\s*[\\/._-]?\\s*(${FX_CCYS})\\b`, 'gi');

const DERIV_VOLATILITY_RE =
  /(?<![A-Z0-9])(?:VOLATILITY|VOL|V)\s*[-_ ]?\s*(10|25|50|75|100|150|200|250)(?:\s*\(\s*1\s*S\s*\)|\s*[-_ ]?\s*1\s*S)?(?:\s*(?:INDEX|IDX))?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;
const DERIV_BOOM_CRASH_RE =
  /(?<![A-Z0-9])(BOOM|CRASH|B|C)\s*[-_ ]?\s*(300|500|600|900|1000)(?:\s*(?:INDEX|IDX))?(?:\s*\(\s*1\s*S\s*\)|\s*[-_ ]?\s*1\s*S)?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;
const DERIV_STEP_EXPLICIT_RE =
  /(?<![A-Z0-9])STEP\s*[-_ ]?\s*(?:INDEX|IDX)(?:\s*[-_ ]?\s*(200|300|400|500))?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;
const DERIV_STEP_NUMBERED_RE =
  /(?<![A-Z0-9])STEP\s*[-_ ]?\s*(200|300|400|500)(?:\s*(?:INDEX|IDX))?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;
const DERIV_STEP_BARE_CTX_RE =
  /(?<![A-Z0-9])STEP(?![A-Z0-9])/gi;
const DERIV_JUMP_RE =
  /(?<![A-Z0-9])(?:JUMP|JMP|J)\s*[-_ ]?\s*(10|25|50|75|100)(?:\s*(?:INDEX|IDX))?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;
const DERIV_RANGE_BREAK_RE =
  /(?<![A-Z0-9])(?:RANGE\s*[-_ ]?\s*BREAK|RB)\s*[-_ ]?\s*(100|200)(?:\s*(?:INDEX|IDX))?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;
const DERIV_DEX_RE =
  /(?<![A-Z0-9])DEX\s*[-_ ]?\s*(600|900|1500)\s*[-_ ]?\s*(UP|DOWN)(?:\s*(?:INDEX|IDX))?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;
const DERIV_DRIFT_RE =
  /(?<![A-Z0-9])(?:DRIFT\s*[-_ ]?\s*SWITCH|DSI)\s*(?:INDEX\s*)?(10|20|30)(?:\s*(?:INDEX|IDX))?(?:\s*[._-](?:M|PRO|RAW|ECN|I))?(?![A-Z0-9])/gi;

function isWordBoundarySafeShortDeriv(matchedText: string, upperFull: string, matchIdx: number): boolean {
  const compact = matchedText.toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Guard short forms like B500 / C1000 / J75 / V75 against random order codes or hashes
  if (/^[VBCJ]\d+/.test(compact)) {
    const before = matchIdx > 0 ? upperFull[matchIdx - 1] : ' ';
    if (/[A-Z0-9@#/_-]/.test(before) && before !== '#' && before !== ' ') return false;
  }
  return true;
}

export function resolveCanonicalDerivSymbol(rawInput: string): string | null {
  const cleaned = String(rawInput || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[._-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const stripBrokerSuffix = cleaned
    .replace(/\.(?:m|pro|raw|ecn|i|c|std)$/i, '')
    .replace(/(?:_i|-pro|-raw|-m)$/i, '')
    .trim();
  const upper = stripBrokerSuffix.toUpperCase();

  let m = /^(?:VOLATILITY|VOL|V)\s*[-_ ]?\s*(10|25|50|75|100|150|200|250)(?:\s*\(\s*1\s*S\s*\)|\s*[-_ ]?\s*1\s*S)?(?:\s*(?:INDEX|IDX))?$/i.exec(upper);
  if (m) {
    const is1s = /1\s*S/i.test(upper);
    return `Volatility ${m[1]}${is1s ? ' (1s)' : ''} Index`;
  }

  m = /^(BOOM|CRASH|B|C)\s*[-_ ]?\s*(300|500|600|900|1000)(?:\s*(?:INDEX|IDX))?(?:\s*\(\s*1\s*S\s*\))?$/i.exec(upper);
  if (m) {
    const prefix = m[1].startsWith('B') ? 'Boom' : 'Crash';
    return `${prefix} ${m[2]} Index`;
  }

  m = /^STEP(?:\s*[-_ ]?\s*(?:INDEX|IDX))?(?:\s*[-_ ]?\s*(200|300|400|500))?$/i.exec(upper);
  if (m) {
    return m[1] ? `Step Index ${m[1]}` : 'Step Index';
  }

  m = /^(?:JUMP|JMP|J)\s*[-_ ]?\s*(10|25|50|75|100)(?:\s*(?:INDEX|IDX))?$/i.exec(upper);
  if (m) {
    return `Jump ${m[1]} Index`;
  }

  m = /^(?:RANGE\s*[-_ ]?\s*BREAK|RB)\s*[-_ ]?\s*(100|200)(?:\s*(?:INDEX|IDX))?$/i.exec(upper);
  if (m) {
    return `Range Break ${m[1]} Index`;
  }

  m = /^DEX\s*[-_ ]?\s*(600|900|1500)\s*[-_ ]?\s*(UP|DOWN)(?:\s*(?:INDEX|IDX))?$/i.exec(upper);
  if (m) {
    return `DEX ${m[1]} ${m[2].toUpperCase()} Index`;
  }

  m = /^(?:DRIFT\s*[-_ ]?\s*SWITCH|DSI)\s*(?:INDEX\s*)?(10|20|30)(?:\s*(?:INDEX|IDX))?$/i.exec(upper);
  if (m) {
    return `Drift Switch Index ${m[1]}`;
  }

  return null;
}

function detectDerivSymbolInText(text: string): { symbol: string; matchedText: string } | null {
  const upper = text.toUpperCase();

  const tryRegex = (re: RegExp, formatter: (m: RegExpExecArray) => string): { symbol: string; matchedText: string } | null => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(upper)) !== null) {
      if (!isWordBoundarySafeShortDeriv(m[0], upper, m.index)) continue;
      const canonical = formatter(m);
      if (canonical) {
        return {
          symbol: canonical,
          matchedText: text.slice(m.index, m.index + m[0].length),
        };
      }
    }
    return null;
  };

  // Explicit multi-word Deriv names first
  return (
    tryRegex(DERIV_DEX_RE, (m) => `DEX ${m[1]} ${m[2].toUpperCase()} Index`) ||
    tryRegex(DERIV_RANGE_BREAK_RE, (m) => `Range Break ${m[1]} Index`) ||
    tryRegex(DERIV_DRIFT_RE, (m) => `Drift Switch Index ${m[1]}`) ||
    tryRegex(DERIV_STEP_EXPLICIT_RE, (m) => (m[1] ? `Step Index ${m[1]}` : 'Step Index')) ||
    tryRegex(DERIV_STEP_NUMBERED_RE, (m) => `Step Index ${m[1]}`) ||
    tryRegex(DERIV_BOOM_CRASH_RE, (m) => `${m[1].startsWith('B') ? 'Boom' : 'Crash'} ${m[2]} Index`) ||
    tryRegex(DERIV_VOLATILITY_RE, (m) => {
      const is1s = /1\s*S/i.test(m[0]);
      return `Volatility ${m[1]}${is1s ? ' (1s)' : ''} Index`;
    }) ||
    tryRegex(DERIV_JUMP_RE, (m) => `Jump ${m[1]} Index`) ||
    (() => {
      // Bare "STEP" only when surrounded by trading context (not "step 1", "step by step", "next step")
      DERIV_STEP_BARE_CTX_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = DERIV_STEP_BARE_CTX_RE.exec(upper)) !== null) {
        const before = upper.slice(Math.max(0, m.index - 18), m.index);
        const after = upper.slice(m.index + m[0].length, m.index + m[0].length + 18);
        if (/\b(?:BY|NEXT|FIRST|SECOND|THIRD|LAST|ETAPE)\s*$/.test(before)) continue;
        if (/^\s*(?:BY|1|2|3|:|\.)\b/.test(after)) continue;
        const lineStart = upper.lastIndexOf('\n', m.index) + 1;
        const lineEndIdx = upper.indexOf('\n', m.index);
        const line = upper.slice(lineStart, lineEndIdx === -1 ? upper.length : lineEndIdx).trim();
        if (
          line === 'STEP' ||
          /\b(?:BUY|SELL|LONG|SHORT|ACHAT|VENTE|LIMIT|STOP)\b/.test(line)
        ) {
          return {
            symbol: 'Step Index',
            matchedText: text.slice(m.index, m.index + m[0].length),
          };
        }
      }
      return null;
    })()
  );
}

function stripDecorativeChars(input: string): string {
  return String(input || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, ' ')
    .replace(/[*_`~•▪▸►◆◇→➜➤│┃┌┐└┘═─]+/g, ' ')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

function parseNumericValue(raw: string): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  let normalized = s;
  if (/^\d{1,3}(?:,\d{3})+\.\d+$/.test(normalized)) {
    normalized = normalized.replace(/,/g, '');
  } else if (normalized.includes(',') && !normalized.includes('.')) {
    normalized = normalized.replace(',', '.');
  } else {
    normalized = normalized.replace(/,/g, '');
  }
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function detectSymbolInText(text: string): { symbol: string; matchedText: string } | null {
  const deriv = detectDerivSymbolInText(text);
  if (deriv) return deriv;

  const upper = text.toUpperCase();

  // Check explicit known non-Deriv symbols & aliases (longest tokens first)
  const uniqueTokens = Array.from(new Set(KNOWN_SYMBOL_TOKENS.map((t) => t.toUpperCase()))).sort(
    (a, b) => b.length - a.length
  );
  for (const tok of uniqueTokens) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![A-Z0-9])${escaped}(?![A-Z0-9])`, 'i');
    const m = re.exec(upper);
    if (m) {
      return {
        symbol: normalizeTradingSymbol(tok),
        matchedText: text.slice(m.index, m.index + m[0].length),
      };
    }
  }

  // Fallback to 6-letter FX pairs (EUR/USD, GBPUSD, etc.)
  FX_PAIR_REGEX.lastIndex = 0;
  let fxMatch: RegExpExecArray | null;
  while ((fxMatch = FX_PAIR_REGEX.exec(upper)) !== null) {
    if (fxMatch[1] !== fxMatch[2]) {
      return {
        symbol: `${fxMatch[1]}${fxMatch[2]}`,
        matchedText: text.slice(fxMatch.index, fxMatch.index + fxMatch[0].length),
      };
    }
  }

  return null;
}

export type PreAnalysisLineRole =
  | 'NOISE'
  | 'MANAGEMENT'
  | 'SYMBOL_DIR'
  | 'ENTRY'
  | 'SL'
  | 'TP'
  | 'TRADING_CLAUSE';

export interface PreAnalyzedLine {
  index: number;
  rawLine: string;
  cleanedLine: string;
  role: PreAnalysisLineRole;
}

export interface TelegramMessagePreAnalysis {
  totalLines: number;
  keptLines: number;
  noiseLinesFiltered: number;
  hasManagementNoise: boolean;
  isPureManagementUpdate: boolean;
  lines: PreAnalyzedLine[];
  cleanSignalText: string;
  cleanTextForSignature: string;
}

const PROMO_NOISE_LINE_RE =
  /^(?:https?:\/\/|t\.me\/|telegram\.me\/|@[\w_]{3,}|join\b|rejoignez\b|contact\b|dm\b|admin\b|disclaimer\b|not\s+financial\s+advice|avertissement\b|gestion\s+du\s+risque\b|bonne\s+chance|good\s+luck|bonjour|hello|good\s+(?:morning|afternoon|evening)|bonsoir|merci|thanks)/i;

const GENERIC_HASHTAG_RE =
  /#(?!(?:XAU|GOLD|EUR|GBP|USD|JPY|NAS|US30|GER|DAX|BTC|ETH|SOL|BOOM|CRASH|STEP|JUMP|VOL|V\d{2,3}|B\d{3,4}|C\d{3,4}|RB\d{3}|DEX|BUY|SELL|LONG|SHORT)\b)[A-Za-z0-9_]+/gi;

function sanitizeLineInlineNoise(rawLine: string): string {
  let s = rawLine
    // Strip URLs & invite links
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b(?:t\.me|telegram\.me)\/\S+/gi, ' ')
    // Strip @mentions (channels, admins) but preserve "@" used before price ("@ 2645")
    .replace(/(^|\s)@[A-Za-z_][A-Za-z0-9_]{2,}\b/g, ' ')
    // Strip generic promo hashtags while keeping trading symbol hashtags
    .replace(GENERIC_HASHTAG_RE, ' ')
    .replace(/#/g, ' ')
    // Strip signal numbering ("Signal #14", "Trade N° 5", "#12")
    .replace(/\b(?:signal|trade|alert|alerte|setup|order|ordre)\s*(?:n[°o]?|#)?\s*\d+\b/gi, ' ')
    .replace(/(^|\s)#\d+\b/g, ' ')
    // Strip dates ("12/12/2026", "12-12-26") & times ("14:30 GMT")
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, ' ')
    .replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\s*(?:GMT|UTC|WAT|CET|EST|EDT|PST|H|HR|HRS)?\b/gi, ' ')
    // Strip percentages ("Risk 2%", "95% winrate"), leverage ("1:500"), pips counters ("+45 pips") & lot hints ("Lot: 0.05")
    .replace(/\b(?:risk|risque|rr|winrate|allocation)\s*[:=]?\s*\d+(?:[.,]\d+)?\s*%?/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*%/g, ' ')
    .replace(/\b1\s*:\s*(?:50|100|200|400|500|1000|2000)\b/gi, ' ')
    .replace(/[+-]?\s*\d+(?:[.,]\d+)?\s*pips?\b/gi, ' ')
    .replace(/\b(?:lots?|volume)\s*[:=@-]?\s*\d+(?:[.,]\d+)?\b/gi, ' ')
    // Strip standalone timeframe badges like "M15", "H1", "H4", "D1" when not part of a symbol
    .replace(/\b(?:M1|M5|M15|M30|H1|H4|D1|W1|MN1)\b/gi, ' ');

  return s.replace(/[ \t]+/g, ' ').trim();
}

export function preAnalyzeTelegramMessageContent(
  rawText: string,
  formatHints?: Partial<SignalFormatRules>
): TelegramMessagePreAnalysis {
  const normalized = stripDecorativeChars(rawText);
  const rawLines = normalized.split('\n');

  const extraBuy = sanitizeKeywordList(formatHints?.buy_keywords);
  const extraSell = sanitizeKeywordList(formatHints?.sell_keywords);
  const extraSl = sanitizeKeywordList(formatHints?.sl_labels);
  const extraTp = sanitizeKeywordList(formatHints?.tp_labels);
  const extraEntry = sanitizeKeywordList(formatHints?.entry_labels);

  const dirUnion = ['BUY', 'LONG', 'ACHAT', 'ACHETER', 'HAUSSIER', 'SELL', 'SHORT', 'VENTE', 'VENDRE', 'BAISSIER', ...extraBuy, ...extraSell]
    .map(escapeRegExp)
    .join('|');
  const slUnion = ['SL', 'STOP\\s*LOSS', 'STOPLOSS', 'PROTECTION', 'INVALIDATION', 'S\\.?L\\.?', ...extraSl.map(escapeRegExp)].join('|');
  const tpUnion = ['TP', 'TAKE\\s*PROFIT', 'TARGET', 'OBJECTIF', 'CIBLE', 'T\\.?P\\.?', ...extraTp.map(escapeRegExp)].join('|');
  const entryUnion = ['ENTRY', 'ENTREE', 'ENTRÉE', 'PRIX', 'PRICE', 'ZONE', 'LIMIT', 'STOP', 'NOW', 'MARKET', ...extraEntry.map(escapeRegExp)].join('|');

  const dirRe = new RegExp(`\\b(?:${dirUnion})\\b`, 'i');
  const slRe = new RegExp(`\\b(?:${slUnion})\\b`, 'i');
  const tpRe = new RegExp(`\\b(?:${tpUnion})(?:\\s*\\d{1,2})?\\b`, 'i');
  const entryRe = new RegExp(`(?:@|\\b(?:${entryUnion})\\b)`, 'i');
  const mgmtRe =
    /\b(?:tp\s*(?:[1-9]\d?)?\s*(?:hit|touch[eé]|reached|done|validated|smash(?:ed)?)|all\s+tp\s+hit|close\s+(?:half|partial|all|positions?)|move\s+sl\s+to\s+(?:be|breakeven|entry)|set\s+be|breakeven|profit\s+booked|bilan\s+du\s+jour|trailing\s+stop)\b/i;

  const analyzedLines: PreAnalyzedLine[] = [];
  let managementCount = 0;
  let signalLineCount = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i].trim();
    if (!rawLine) continue;

    // Expand pipe-separated segments cleanly as separate logical clauses if needed while keeping line intact
    const cleanedLine = sanitizeLineInlineNoise(rawLine);
    if (!cleanedLine) {
      analyzedLines.push({ index: i, rawLine, cleanedLine: '', role: 'NOISE' });
      continue;
    }

    const hasSym = Boolean(detectSymbolInText(cleanedLine));
    const hasDir = dirRe.test(cleanedLine);
    const hasSl = slRe.test(cleanedLine) && /\d/.test(cleanedLine);
    const hasTp = tpRe.test(cleanedLine) && /\d/.test(cleanedLine);
    const hasEntry = entryRe.test(cleanedLine) && /\d/.test(cleanedLine);
    const hasZoneNums = /\d+(?:[.,]\d+)?\s*(?:-|–|—|\/|\bà\b|\bto\b)\s*\d+(?:[.,]\d+)?/i.test(cleanedLine);
    const isMgmt = mgmtRe.test(cleanedLine);
    const isPromo = PROMO_NOISE_LINE_RE.test(rawLine) || PROMO_NOISE_LINE_RE.test(cleanedLine);

    const nextNonEmptyLine = rawLines
      .slice(i + 1)
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    const nextStartsWithNumber = Boolean(nextNonEmptyLine && /^\d+(?:[.,]\d+)?/.test(nextNonEmptyLine));
    const isStandaloneTpHeader =
      !hasTp &&
      nextStartsWithNumber &&
      new RegExp(`^(?:${tpUnion})\\s*[:=\\-–—]?$`, 'i').test(cleanedLine);
    const isStandaloneSlHeader =
      !hasSl &&
      nextStartsWithNumber &&
      new RegExp(`^(?:${slUnion})\\s*[:=\\-–—]?$`, 'i').test(cleanedLine);
    const isStandaloneEntryHeader =
      !hasEntry &&
      nextStartsWithNumber &&
      new RegExp(`^(?:${entryUnion})\\s*[:=\\-–—]?$`, 'i').test(cleanedLine);

    let role: PreAnalysisLineRole = 'NOISE';
    if (isMgmt && !hasSl && !hasEntry && !hasZoneNums && !hasDir) {
      role = 'MANAGEMENT';
      managementCount++;
    } else if ((hasSl || isStandaloneSlHeader) && !hasTp && !hasEntry && !hasSym && !hasDir) {
      role = 'SL';
      signalLineCount++;
    } else if ((hasTp || isStandaloneTpHeader) && !hasSl && !hasEntry && !hasSym && !hasDir) {
      role = 'TP';
      signalLineCount++;
    } else if (hasSym || hasDir) {
      role = 'SYMBOL_DIR';
      signalLineCount++;
    } else if (hasSl || hasTp || hasEntry || hasZoneNums || isStandaloneEntryHeader) {
      role = hasEntry || hasZoneNums || isStandaloneEntryHeader ? 'ENTRY' : 'TRADING_CLAUSE';
      signalLineCount++;
    } else if (!isPromo && /^\d+(?:[.,]\d+)?(?:\s*[/\-–—]\s*\d+(?:[.,]\d+)?)*$/.test(cleanedLine)) {
      // Pure numeric line (e.g. "2665 / 2675" or TP continuation line) — keep only if other lines already look like a signal
      role = 'TRADING_CLAUSE';
      signalLineCount++;
    } else {
      role = 'NOISE';
    }

    analyzedLines.push({
      index: i,
      rawLine,
      cleanedLine,
      role,
    });
  }

  const kept = analyzedLines.filter((l) => l.role !== 'NOISE' && l.role !== 'MANAGEMENT');
  const noiseFiltered = analyzedLines.length - kept.length;
  const cleanSignalText = kept.map((l) => l.cleanedLine).filter(Boolean).join('\n');
  const cleanTextForSignature = kept
    .map((l) => l.cleanedLine)
    .filter(Boolean)
    .join('\n');

  const hasSlOrTp = analyzedLines.some((l) => l.role === 'SL' || l.role === 'TP' || (slRe.test(l.cleanedLine) && /\d/.test(l.cleanedLine)));
  const isPureManagementUpdate =
    managementCount > 0 && !(signalLineCount >= 2 && hasSlOrTp);

  return {
    totalLines: analyzedLines.length,
    keptLines: kept.length,
    noiseLinesFiltered: noiseFiltered,
    hasManagementNoise: managementCount > 0,
    isPureManagementUpdate,
    lines: analyzedLines,
    cleanSignalText: cleanSignalText || normalized.trim(),
    cleanTextForSignature: cleanTextForSignature || normalized.trim(),
  };
}

export function computeSignalStructuralSignature(rawText: string): {
  signature: string;
  templatePreview: string;
} {
  const pre = preAnalyzeTelegramMessageContent(rawText);
  const ipdaMeta = extractIpdaMetadataFromText(rawText);
  if (hasIpdaTechnicalData(ipdaMeta)) {
    const quickCompact = buildCompactIpdaPayload({
      rawText,
      isValidSignal: true,
      ipda: ipdaMeta,
    });
    const ipdaPreview = buildCompactIpdaTemplatePreview(quickCompact);
    if (ipdaPreview && !ipdaPreview.includes('"is_valid_ipda_signal":false')) {
      const sig = crypto
        .createHash('sha256')
        .update(ipdaPreview.toLowerCase())
        .digest('hex')
        .slice(0, 24);
      return { signature: sig, templatePreview: ipdaPreview.slice(0, 400) };
    }
  }
  const stripped = stripTelegramNoiseText(rawText);
  let normalized = stripped || pre.cleanTextForSignature || stripDecorativeChars(rawText);

  // Replace Deriv synthetic indices with {SYM} BEFORE replacing numbers (protects 10, 25, 50, 75, 100, 300, 500, 1000, 1s)
  for (const derivRe of [
    DERIV_DEX_RE,
    DERIV_RANGE_BREAK_RE,
    DERIV_DRIFT_RE,
    DERIV_STEP_EXPLICIT_RE,
    DERIV_STEP_NUMBERED_RE,
    DERIV_BOOM_CRASH_RE,
    DERIV_VOLATILITY_RE,
    DERIV_JUMP_RE,
  ]) {
    derivRe.lastIndex = 0;
    normalized = normalized.replace(derivRe, '{SYM}');
  }

  // Replace recognized symbols with {SYM} BEFORE replacing numbers (protects US30, NAS100, GER40)
  const sortedTokens = Array.from(new Set(KNOWN_SYMBOL_TOKENS.map((t) => t.toUpperCase()))).sort(
    (a, b) => b.length - a.length
  );
  for (const tok of sortedTokens) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    normalized = normalized.replace(
      new RegExp(`(?<![A-Z0-9])${escaped}(?![A-Z0-9])`, 'gi'),
      '{SYM}'
    );
  }
  normalized = normalized.replace(FX_PAIR_REGEX, '{SYM}');

  // Normalize direction & TP/SL labels (supports TP1..TP99 including "TP1." notation)
  normalized = normalized
    .replace(/\b(?:STOP\s*LOSS|STOPLOSS|S\.?L\.?)\b\.?/gi, 'SL')
    .replace(/\b(?:TAKE\s*PROFIT|T\.?P\.?)\s*([1-9]\d?)\b\.?/gi, 'TP$1')
    .replace(/\b(?:TAKE\s*PROFIT|T\.?P\.?)\b\.?/gi, 'TP')
    .replace(/\bTP\s*([1-9]\d?)\b\.?/gi, 'TP$1');

  // Replace numbers with {NUM}
  normalized = normalized.replace(/\b\d+(?:[.,]\d+)?\b/g, '{NUM}');

  const lines = normalized
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0);

  const templatePreview = lines.join('\n').slice(0, 400);
  const signature = crypto
    .createHash('sha256')
    .update(templatePreview.toLowerCase())
    .digest('hex')
    .slice(0, 24);

  return { signature, templatePreview };
}

export function extractSignalLocallyFromText(
  rawText: string,
  formatHints?: Partial<SignalFormatRules>
): LocalSignalExtractionResult | null {
  const pre = preAnalyzeTelegramMessageContent(rawText, formatHints);
  const cleaned = pre.cleanSignalText;
  if (!cleaned.trim()) return null;

  const extraBuy = sanitizeKeywordList(formatHints?.buy_keywords);
  const extraSell = sanitizeKeywordList(formatHints?.sell_keywords);
  const extraSlLabels = sanitizeKeywordList(formatHints?.sl_labels);
  const extraTpLabels = sanitizeKeywordList(formatHints?.tp_labels);
  const extraEntryLabels = sanitizeKeywordList(formatHints?.entry_labels);

  const buyPatterns = ['BUY', 'LONG', 'ACHAT', 'ACHETER', 'HAUSSIER', ...extraBuy.map(escapeRegExp)];
  const sellPatterns = ['SELL', 'SHORT', 'VENTE', 'VENDRE', 'BAISSIER', ...extraSell.map(escapeRegExp)];
  const buyRegex = new RegExp(`\\b(?:${buyPatterns.join('|')})\\b`, 'i');
  const sellRegex = new RegExp(`\\b(?:${sellPatterns.join('|')})\\b`, 'i');

  const hasBuy = buyRegex.test(cleaned);
  const hasSell = sellRegex.test(cleaned);
  if (hasBuy === hasSell) return null; // Neither or ambiguous across the full message
  const action: 'BUY' | 'SELL' = hasBuy ? 'BUY' : 'SELL';

  let symFound = detectSymbolInText(cleaned);
  const allDirUnion = [...buyPatterns, ...sellPatterns].join('|');
  if (
    !symFound &&
    (new RegExp(`\\bOR\\b(?=\\s+(?:${allDirUnion}))`, 'i').test(cleaned) ||
      new RegExp(`\\b(?:${allDirUnion})\\s+(?:SUR\\s+)?(?:L')?\\bOR\\b`, 'i').test(cleaned))
  ) {
    symFound = { symbol: 'XAUUSD', matchedText: 'OR' };
  }
  if (!symFound && formatHints?.default_symbol) {
    const fallbackSym = normalizeTradingSymbol(formatHints.default_symbol);
    if (fallbackSym) {
      symFound = { symbol: fallbackSym, matchedText: '' };
    }
  }
  if (!symFound || !symFound.symbol) return null;

  const hasLimit = /\bLIMIT\b/i.test(cleaned);
  const hasStop = /\bSTOP\b(?!\s*LOSS)/i.test(cleaned);

  const tpLabelUnion = [
    'TP',
    'TAKE\\s*PROFIT',
    'TARGET',
    'OBJECTIF',
    'CIBLE',
    'T\\.?P\\.?',
    ...extraTpLabels.map(escapeRegExp),
  ].join('|');
  const slLabelUnion = [
    'SL',
    'STOP\\s*LOSS',
    'STOPLOSS',
    'PROTECTION',
    'INVALIDATION',
    'S\\.?L\\.?',
    ...extraSlLabels.map(escapeRegExp),
  ].join('|');

  // Smart multi-pass extraction across ALL pre-analyzed segments (never stops at line 1)
  const segments = cleaned
    .split(/\n|\|/)
    .map((s) => s.trim())
    .filter(Boolean);

  let sl: number | null = null;
  const explicitTps: Record<number, number> = {};
  const unnumberedTps: number[] = [];
  const entrySegments: string[] = [];
  let expectingTpContinuation = false;

  for (let idx = 0; idx < segments.length; idx++) {
    let working = segments[idx];
    let extractedMeta = false;

    // 0. Continuation of a multi-line "TP:" header followed by bare numbers on next line
    if (
      expectingTpContinuation &&
      !new RegExp(`\\b(?:${slLabelUnion}|${tpLabelUnion})\\b`, 'i').test(working) &&
      /^(?:[-•*]?\s*\d+(?:[.,]\d+)?(?:\s*[/\-–—]\s*\d+(?:[.,]\d+)?)*)$/.test(working)
    ) {
      const numMatches = working.match(/\d+(?:[.,]\d+)?/g) || [];
      for (const rawN of numMatches) {
        const val = parseNumericValue(rawN);
        if (val !== null) unnumberedTps.push(val);
      }
      continue;
    }
    expectingTpContinuation = false;

    // 1. Extract all numbered TPs (TP1, TP 2, Take Profit 3, Objectif 4, T.P.1. = 3772, etc.)
    const tpNumRegex = new RegExp(
      `\\b(?:${tpLabelUnion})\\s*([1-9]\\d?)\\b\\.?\\s*[:=@\\-]?\\s*(\\d+(?:[.,]\\d+)?)`,
      'gi'
    );
    const tpNumMatches = Array.from(working.matchAll(tpNumRegex));
    if (tpNumMatches.length > 0) {
      for (const m of tpNumMatches) {
        const tpIdx = Number(m[1]);
        const val = parseNumericValue(m[2]);
        if (
          val !== null &&
          Number.isFinite(tpIdx) &&
          tpIdx >= 1 &&
          tpIdx <= 20 &&
          explicitTps[tpIdx] === undefined
        ) {
          explicitTps[tpIdx] = val;
        }
      }
      working = working.replace(tpNumRegex, ' ').trim();
      extractedMeta = true;
    }

    // 2. Extract SL on the same or separate segment
    const slRegex = new RegExp(
      `\\b(?:${slLabelUnion})\\b\\.?\\s*[:=@\\-]?\\s*(\\d+(?:[.,]\\d+)?)`,
      'i'
    );
    const slMatch = slRegex.exec(working);
    if (slMatch) {
      const val = parseNumericValue(slMatch[1]);
      if (val !== null && sl === null) sl = val;
      working = working.replace(slRegex, ' ').trim();
      extractedMeta = true;
    }

    // 3. Extract unnumbered TP list (e.g. "TP: 3772 / 3769 / 3766" or "Objectif 3772")
    const tpUnnumberedRegex = new RegExp(
      `\\b(?:${tpLabelUnion})\\b\\.?\\s*[:=@\\-]?\\s*([\\d.,\\s/\\-]+)$`,
      'i'
    );
    const tpUnnumberedMatch = tpUnnumberedRegex.exec(working);
    if (tpUnnumberedMatch) {
      const numMatches = tpUnnumberedMatch[1].match(/\d+(?:[.,]\d+)?/g) || [];
      for (const rawN of numMatches) {
        const val = parseNumericValue(rawN);
        if (val !== null) unnumberedTps.push(val);
      }
      working = working.replace(tpUnnumberedRegex, ' ').trim();
      extractedMeta = true;
    } else if (new RegExp(`^\\s*(?:${tpLabelUnion})\\s*[:=@\\-]?\\s*$`, 'i').test(working)) {
      expectingTpContinuation = true;
      continue;
    }

    if (working && (!extractedMeta || /\d/.test(working))) {
      entrySegments.push(working);
    }
  }

  const combinedTps: number[] = [];
  const explicitIndices = Object.keys(explicitTps)
    .map(Number)
    .sort((a, b) => a - b);
  for (const idx of explicitIndices) {
    const val = explicitTps[idx];
    if (val !== undefined && !combinedTps.some((existing) => Math.abs(existing - val) <= 1e-6)) {
      combinedTps.push(val);
    }
  }
  for (const val of unnumberedTps) {
    if (combinedTps.length < 20 && !combinedTps.some((existing) => Math.abs(existing - val) <= 1e-6)) {
      combinedTps.push(val);
    }
  }

  if (sl === null && combinedTps.length === 0) {
    return null;
  }

  if (action === 'BUY') {
    combinedTps.sort((a, b) => a - b);
  } else {
    combinedTps.sort((a, b) => b - a);
  }

  // Strip the matched symbol token & all Deriv index names from entry segments before searching for entry prices
  const stripMatchedSymbol = (seg: string): string => {
    let out = seg;
    if (symFound?.matchedText) {
      const escapedSym = escapeRegExp(symFound.matchedText);
      out = out.replace(new RegExp(`(?<![A-Z0-9])${escapedSym}(?![A-Z0-9])`, 'gi'), ' ');
    }
    const canonicalSym = symFound?.symbol || '';
    if (canonicalSym) {
      out = out.replace(new RegExp(`(?<![A-Z0-9])${escapeRegExp(canonicalSym)}(?![A-Z0-9])`, 'gi'), ' ');
    }
    return out.trim();
  };

  const cleanedEntryLines = entrySegments.map(stripMatchedSymbol).filter(Boolean);
  const entryText = cleanedEntryLines.join('\n');

  let entryMin: number | null = null;
  let entryMax: number | null = null;
  let executionKind: 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE' = 'MARKET';

  const entryLabelUnion = [
    'ENTRY',
    'ENTREE',
    'ENTRÉE',
    'PRIX',
    'PRICE',
    'ZONE',
    'LIMIT',
    'STOP',
    'NOW',
    'MARKET',
    ...buyPatterns,
    ...sellPatterns,
    ...extraEntryLabels.map(escapeRegExp),
  ].join('|');

  const isPlausiblePriceVsTargets = (candidate: number): boolean => {
    const refs = [sl, ...combinedTps].filter((v): v is number => v !== null && v > 0);
    if (refs.length === 0) return true;
    const medianRef = refs[Math.floor(refs.length / 2)];
    const ratio = candidate / medianRef;
    if (ratio < 0.25 || ratio > 4.0) return false;
    if (sl !== null) {
      if (action === 'BUY' && sl >= candidate) return false;
      if (action === 'SELL' && sl <= candidate) return false;
    }
    if (combinedTps.length > 0) {
      if (action === 'BUY' && combinedTps[0] <= candidate) return false;
      if (action === 'SELL' && combinedTps[0] >= candidate) return false;
    }
    return true;
  };

  const zoneRegex = /(\d+(?:[.,]\d+)?)\s*(?:-|–|—|\/|\bà\b|\bto\b)\s*(\d+(?:[.,]\d+)?)/gi;
  let zonePicked: { min: number; max: number } | null = null;
  let zm: RegExpExecArray | null;
  while ((zm = zoneRegex.exec(entryText)) !== null) {
    const a = parseNumericValue(zm[1]);
    const b = parseNumericValue(zm[2]);
    if (a !== null && b !== null && isPlausiblePriceVsTargets(a) && isPlausiblePriceVsTargets(b)) {
      zonePicked = { min: Math.min(a, b), max: Math.max(a, b) };
      break;
    }
  }

  if (zonePicked) {
    entryMin = zonePicked.min;
    entryMax = zonePicked.max;
    executionKind =
      Math.abs(entryMax - entryMin) > 1e-6
        ? 'ZONE'
        : hasLimit
          ? 'LIMIT'
          : hasStop
            ? 'STOP'
            : 'MARKET';
  } else {
    const labeledEntryRe = new RegExp(
      `(?:@|\\b(?:${entryLabelUnion})\\b)\\s*[:=@-]?\\s*(\\d+(?:[.,]\\d+)?)`,
      'gi'
    );
    let labeledCandidate: number | null = null;
    let lm: RegExpExecArray | null;
    while ((lm = labeledEntryRe.exec(entryText)) !== null) {
      const val = parseNumericValue(lm[1]);
      if (val !== null && isPlausiblePriceVsTargets(val)) {
        labeledCandidate = val;
        break;
      }
    }

    if (labeledCandidate !== null) {
      entryMin = labeledCandidate;
      entryMax = labeledCandidate;
      executionKind = hasLimit ? 'LIMIT' : hasStop ? 'STOP' : 'MARKET';
    } else {
      // Last-resort bare price scan across ALL kept entry lines (strictly requiring geometric + scale match!)
      const bareMatches = Array.from(entryText.matchAll(/\b(\d+(?:[.,]\d+)?)\b/g));
      for (const bm of bareMatches) {
        const val = parseNumericValue(bm[1]);
        if (val !== null && isPlausiblePriceVsTargets(val)) {
          entryMin = val;
          entryMax = val;
          executionKind = hasLimit ? 'LIMIT' : hasStop ? 'STOP' : 'MARKET';
          break;
        }
      }
    }
  }

  // Smart geometric sanity check against contradictory SL/TP direction when entry is explicit
  const refEntry = entryMin !== null && entryMax !== null ? (entryMin + entryMax) / 2 : null;
  if (refEntry !== null && sl !== null) {
    if (action === 'BUY' && sl >= refEntry) return null;
    if (action === 'SELL' && sl <= refEntry) return null;
  }
  if (refEntry !== null && combinedTps.length > 0) {
    const firstTp = combinedTps[0];
    if (action === 'BUY' && firstTp <= refEntry) return null;
    if (action === 'SELL' && firstTp >= refEntry) return null;
  }

  const tp1 = combinedTps[0] ?? null;
  const tp2 = combinedTps[1] ?? null;
  const tp3 = combinedTps[2] ?? null;
  const confidenceScore = sl !== null && combinedTps.length > 0 && refEntry !== null ? 0.96 : 0.9;

  const parsed: TelegramParsedSignal = {
    is_valid_signal: true,
    rejection_reason: '',
    should_save_signal: true,
    should_learn_format: true,
    decision_reason: `Signal valide retenu et vérifié sur ${pre.keptLines}/${pre.totalLines} ligne(s) utile(s) par Regex + Smart Parser Node.js.`,
    preanalysis: {
      total_lines: pre.totalLines,
      kept_lines: pre.keptLines,
      noise_lines_filtered: pre.noiseLinesFiltered,
      has_management_noise: pre.hasManagementNoise,
    },
    symbol: symFound.symbol,
    action,
    execution_kind: executionKind,
    entry_min: entryMin,
    entry_max: entryMax,
    sl,
    tp1,
    tp2,
    tp3,
    tp_targets: combinedTps,
    confidence: confidenceScore,
    notes: 'Extraction multi-ligne Regex + Smart Parser Node.js',
  };

  return {
    parsed,
    rules: {
      has_zone: executionKind === 'ZONE',
      tp_count: combinedTps.length,
      has_sl: sl !== null,
      execution_kind: executionKind,
      ...(extraBuy.length > 0 ? { buy_keywords: extraBuy } : {}),
      ...(extraSell.length > 0 ? { sell_keywords: extraSell } : {}),
      ...(extraSlLabels.length > 0 ? { sl_labels: extraSlLabels } : {}),
      ...(extraTpLabels.length > 0 ? { tp_labels: extraTpLabels } : {}),
      ...(extraEntryLabels.length > 0 ? { entry_labels: extraEntryLabels } : {}),
      ...(formatHints?.default_symbol ? { default_symbol: normalizeTradingSymbol(formatHints.default_symbol) } : {}),
    },
  };
}

export function deriveFormatRulesFromParsed(
  parsed: TelegramParsedSignal,
  extraHints?: Partial<SignalFormatRules>
): SignalFormatRules {
  const hints = { ...(parsed.format_hints || {}), ...(extraHints || {}) };
  const tpCount = getParsedTpTargets(parsed).length;
  const hasZone =
    parsed.execution_kind === 'ZONE' ||
    (parsed.entry_min !== null &&
      parsed.entry_max !== null &&
      Math.abs(parsed.entry_max - parsed.entry_min) > 1e-6);

  const rules: SignalFormatRules = {
    has_zone: hasZone,
    tp_count: tpCount,
    has_sl: parsed.sl !== null && parsed.sl > 0,
    execution_kind: parsed.execution_kind,
  };

  const buyKw = sanitizeKeywordList(hints.buy_keywords);
  const sellKw = sanitizeKeywordList(hints.sell_keywords);
  const slLbl = sanitizeKeywordList(hints.sl_labels);
  const tpLbl = sanitizeKeywordList(hints.tp_labels);
  const entryLbl = sanitizeKeywordList(hints.entry_labels);
  if (buyKw.length > 0) rules.buy_keywords = buyKw;
  if (sellKw.length > 0) rules.sell_keywords = sellKw;
  if (slLbl.length > 0) rules.sl_labels = slLbl;
  if (tpLbl.length > 0) rules.tp_labels = tpLbl;
  if (entryLbl.length > 0) rules.entry_labels = entryLbl;
  if (hints.default_symbol) rules.default_symbol = normalizeTradingSymbol(hints.default_symbol);
  if (hints.agent_note) rules.agent_note = String(hints.agent_note).slice(0, 240);
  if (hints.learned_by) rules.learned_by = hints.learned_by;
  return rules;
}

function approxEqualNumber(a: number | null, b: number | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return Math.abs(a - b) <= 1e-4;
}

export function getParsedTpTargets(parsed: {
  tp_targets?: Array<number | null>;
  tp1?: number | null;
  tp2?: number | null;
  tp3?: number | null;
}): number[] {
  const source =
    Array.isArray(parsed.tp_targets) && parsed.tp_targets.length > 0
      ? parsed.tp_targets
      : [parsed.tp1 ?? null, parsed.tp2 ?? null, parsed.tp3 ?? null];
  const deduped: number[] = [];
  for (const val of source) {
    if (val !== null && val !== undefined && Number.isFinite(Number(val)) && Number(val) > 0) {
      const num = Number(val);
      if (!deduped.some((existing) => Math.abs(existing - num) <= 1e-6)) {
        deduped.push(num);
      }
    }
  }
  return deduped.slice(0, 20);
}

export function verifyLocalMatchWithGemini(
  rawText: string,
  geminiParsed: TelegramParsedSignal
): LocalSignalExtractionResult | null {
  if (!geminiParsed.is_valid_signal || !geminiParsed.symbol || !geminiParsed.action) {
    return null;
  }
  const local = extractSignalLocallyFromText(rawText);
  if (!local || !local.parsed.is_valid_signal) return null;

  if (local.parsed.symbol !== normalizeTradingSymbol(geminiParsed.symbol)) return null;
  if (local.parsed.action !== geminiParsed.action) return null;
  if (!approxEqualNumber(local.parsed.sl, geminiParsed.sl)) return null;

  const localTps = getParsedTpTargets(local.parsed);
  const aiTps = getParsedTpTargets(geminiParsed);
  if (localTps.length !== aiTps.length) return null;
  for (let i = 0; i < localTps.length; i++) {
    if (!approxEqualNumber(localTps[i], aiTps[i])) return null;
  }

  if (!approxEqualNumber(local.parsed.entry_min, geminiParsed.entry_min)) return null;
  if (!approxEqualNumber(local.parsed.entry_max, geminiParsed.entry_max)) return null;

  return local;
}

function getGeminiClient(explicitApiKey?: string): GoogleGenAI {
  const apiKey = explicitApiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    throw new Error(
      'Aucune clé API Gemini configurée. Renseignez votre clé BYOK dans Signaux Telegram > Configuration.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface NormalizedChannelInfo {
  channelType: 'username' | 'id';
  normalizedIdentifier: string;
  displayIdentifier: string;
  username: string | null;
}

export function normalizeChannelIdentifier(rawInput: string): NormalizedChannelInfo | null {
  let raw = String(rawInput || '').trim();
  if (!raw) return null;

  // Strip common t.me URL prefixes
  raw = raw
    .replace(/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\/s\//i, '')
    .replace(/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\//i, '')
    .replace(/^(?:t\.me|telegram\.me)\/s\//i, '')
    .replace(/^(?:t\.me|telegram\.me)\//i, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '')
    .trim();

  if (/^-\d{5,20}$/.test(raw)) {
    return {
      channelType: 'id',
      normalizedIdentifier: raw,
      displayIdentifier: raw,
      username: null,
    };
  }

  const cleanUser = raw.replace(/^@+/, '');
  if (/^[A-Za-z0-9_]{4,64}$/.test(cleanUser)) {
    return {
      channelType: 'username',
      normalizedIdentifier: `@${cleanUser.toLowerCase()}`,
      displayIdentifier: `@${cleanUser}`,
      username: cleanUser,
    };
  }

  return null;
}

export function normalizeTradingSymbol(rawSym: string): string {
  const derivCanonical = resolveCanonicalDerivSymbol(rawSym);
  if (derivCanonical) return derivCanonical;

  const cleaned = String(rawSym || '')
    .toUpperCase()
    .replace(/[\s/._-]+/g, '')
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';

  const aliases: Record<string, string> = {
    GOLD: 'XAUUSD',
    XAU: 'XAUUSD',
    XAUUSDM: 'XAUUSD',
    SILVER: 'XAGUSD',
    XAG: 'XAGUSD',
    US100: 'NAS100',
    USTEC: 'NAS100',
    NASDAQ: 'NAS100',
    NASDAQ100: 'NAS100',
    NDX: 'NAS100',
    NQ: 'NAS100',
    US30: 'US30',
    DJ30: 'US30',
    DOW: 'US30',
    DOWJONES: 'US30',
    WS30: 'US30',
    SP500: 'SPX500',
    US500: 'SPX500',
    SPX: 'SPX500',
    GER40: 'DE40',
    GER30: 'DE40',
    DAX: 'DE40',
    DAX40: 'DE40',
    WTI: 'USOIL',
    OIL: 'USOIL',
    CRUDE: 'USOIL',
    CRUDEOIL: 'USOIL',
    BRENT: 'UKOIL',
    BTC: 'BTCUSD',
    BTCUSDT: 'BTCUSD',
    BITCOIN: 'BTCUSD',
    ETH: 'ETHUSD',
    ETHUSDT: 'ETHUSD',
    ETHEREUM: 'ETHUSD',
    SOL: 'SOLUSD',
    SOLUSDT: 'SOLUSD',
    GJ: 'GBPJPY',
    GU: 'GBPUSD',
    EU: 'EURUSD',
    EJ: 'EURJPY',
    UJ: 'USDJPY',
    UCAD: 'USDCAD',
    UCHF: 'USDCHF',
    AU: 'AUDUSD',
    NU: 'NZDUSD',
  };

  if (aliases[cleaned]) return aliases[cleaned];
  if (cleaned.endsWith('USDT') && cleaned.length > 4) return `${cleaned.slice(0, -4)}USD`;
  if (cleaned.endsWith('USD') || cleaned.length === 6) return cleaned;
  return cleaned;
}

const SYMBOL_ALIASES_IN_PROMPT =
  'GOLD/XAU -> XAUUSD, SILVER/XAG -> XAGUSD, US100/USTEC/NASDAQ -> NAS100, DJ30/DOW -> US30, US500/SP500 -> SPX500, DAX/GER40 -> DE40, WTI/OIL -> USOIL, BTC -> BTCUSD, ETH -> ETHUSD, EUR/USD -> EURUSD ; et pour Deriv Synthétiques garde le nom MT5 exact : V75/Volatility 75 -> "Volatility 75 Index", V75 1s -> "Volatility 75 (1s) Index", V10/V25/V50/V100/V150/V200/V250 (et variantes 1s) -> "Volatility <N> [(1s)] Index", B300/B500/B1000 -> "Boom <N> Index", C300/C500/C1000 -> "Crash <N> Index", STEP -> "Step Index" (ou "Step Index 200/300/400/500"), J10/J25/J50/J75/J100 -> "Jump <N> Index", RB100/RB200 -> "Range Break <N> Index", DEX 600/900/1500 UP/DOWN -> "DEX <N> <UP|DOWN> Index".';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeGeminiError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err || 'Erreur Gemini AI');
  if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
    return new Error(
      'Quota Gemini AI dépassé (limite journalière atteinte). Vérifiez la clé API ou utilisez une clé facturée dans Settings > Secrets.'
    );
  }
  if (/UNAVAILABLE|503/i.test(msg)) {
    return new Error(
      'Service Gemini AI temporairement surchargé (503). Veuillez réessayer dans quelques instants.'
    );
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|400|403/i.test(msg)) {
    return new Error('Clé GEMINI_API_KEY invalide ou non autorisée. Vérifiez Settings > Secrets.');
  }
  return err instanceof Error ? err : new Error(msg);
}

const TEXT_SIGNAL_SYSTEM_INSTRUCTION = `Tu es un extracteur de données strict spécialisé dans la terminologie IPDA/ICT et les signaux de trading Forex/Or/Indices/Crypto/Indices Synthétiques Deriv provenant de canaux Telegram.
Analyse le message fourni. Ignore tout texte conversationnel, émotionnel, promotionnel ou hors contexte trading. Extrais uniquement les éléments techniques IPDA (actif, unité de temps, direction, zones de liquidité BSL/SSL, FVG, OB, OTE, prix d'entrée, SL, TP) tout en conservant la compatibilité avec les signaux classiques (symbole, BUY/SELL, entrée, SL, TP) sans mention IPDA.
Si le message ne contient aucune donnée IPDA ni signal classique exploitable, renvoie is_valid_signal = false, should_save_signal = false, should_learn_format = false (équivalent {"is_valid_ipda_signal": false}).

Règles strictes :
1. Pré-analyse complète de TOUTES les lignes : lis intégralement toutes les lignes du message du début à la fin (ne t'arrête JAMAIS à la 1re ligne). Ignore les entêtes bruitées ("VIP SIGNAL #14", dates, heures, liens t.me, @canaux, hashtags, pourcentages de risque, mentions de lots) afin de ne JAMAIS prendre un numéro de ligne 1 pour un prix d'entrée.
2. Décision d'enregistrement (is_valid_signal & should_save_signal) : mets is_valid_signal = true ET should_save_signal = true UNIQUEMENT s'il s'agit d'un nouveau signal d'entrée tradable (BUY ou SELL) sur un actif financier identifiable, avec au moins un Stop Loss (SL) ou des Take Profits (TP) clairs et exploitables.
3. Si c'est un suivi de position ("TP1 hit", "Close half", "Move SL to BE"), un bilan, une publicité, un commentaire ou un signal ambigu/incomplet, mets is_valid_signal = false, should_save_signal = false, should_learn_format = false, et explique clairement la décision en français dans decision_reason et rejection_reason.
4. Apprentissage du format (should_learn_format & format_hints) : pour tout signal valide retenu, indique should_learn_format = true (sauf message ponctuel atypique non réutilisable) et remplis format_hints avec les éventuels mots-clés spécifiques du canal (buy_keywords, sell_keywords, sl_labels, tp_labels, entry_labels, agent_note).
5. Normalisation du symbole (${SYMBOL_ALIASES_IN_PROMPT}).
6. Zone d'entrée :
   - Si une plage/zone d'entrée est indiquée (ex: "2645 - 2650", "Zone 14520/14545", "@ 2645-2652"), mets execution_kind = "ZONE", entry_min = borne basse, entry_max = borne haute.
   - Si un prix unique est indiqué, mets entry_min = entry_max = ce prix, et execution_kind = "LIMIT", "STOP", ou "MARKET" selon le wording ("Buy Limit", "Buy Stop", "Sell Limit", "Sell Stop", ou "NOW"/"Market").
   - Si aucune valeur numérique d'entrée n'est donnée ("BUY Volatility 75 Index NOW"), mets execution_kind = "MARKET", entry_min = null, entry_max = null.
7. Multi-TP avec même SL : extrais TOUS les Take Profits présents dans le message (TP1, TP2, TP3, TP4, TP5, TP6, etc.) dans le tableau tp_targets (du plus proche au plus éloigné de l'entrée), mets également les 3 premiers dans tp1, tp2, tp3, et le Stop Loss unique dans sl. Si un champ n'existe pas, mets null (ou [] pour tp_targets).`;

const VISION_SIGNAL_SYSTEM_INSTRUCTION = `Tu es un analyseur vision expert de signaux de trading envoyés sous forme d'image dans Telegram :
- SOIT une capture d'écran de graphique MetaTrader 5 (MT5) / TradingView avec zones, flèches et niveaux de prix (image_kind = "chart"),
- SOIT une carte texte / affiche / visuel graphique contenant un signal écrit (symbole, BUY/SELL, entrée/zone ou Market, SL, TP1..TPN) (image_kind = "text_card").
Tu analyses l'image ET l'éventuelle légende texte associée ensemble pour extraire un signal complet en JSON.

Règles strictes :
1. Classification (image_kind & is_valid_signal & should_save_signal) :
   - Si l'image est un bilan de profits MT5 bleu, un solde de compte, un mème, une publicité sans signal ou une image illisible sans actif/direction/niveaux exploitables, mets image_kind = "non_signal", is_valid_signal = false, should_save_signal = false, et explique pourquoi en français dans decision_reason et rejection_reason.
   - Sinon mets is_valid_signal = true, should_save_signal = true et image_kind = "chart" ou "text_card".
2. Symbole (${SYMBOL_ALIASES_IN_PROMPT}) : lis l'actif en haut à gauche du graphique, sur la carte texte, ou dans la légende Telegram.
3. Si image_kind = "chart" (Graphique MT5 / TradingView) :
   - Lis chart_current_price sur l'axe vertical droit ou les boutons BUY/SELL.
   - Inspecte chaque rectangle/zone colorée, ligne horizontale SL/TP et flèche directionnelle -> chaque zone indépendante forme une entrée dans setups[] (avec action, execution_kind MARKET/LIMIT/STOP, entry_price, sl, tp_targets[], tp1..tp3, label).
   - BUY sous le prix actuel : bord haut = entry_price, bord bas = sl. SELL au-dessus du prix actuel : bord bas = entry_price, bord haut = sl.
   - Remplis aussi les champs racine (action, execution_kind, entry_min, entry_max, sl, tp1..tp3, tp_targets) depuis setups[0].
4. Si image_kind = "text_card" (Carte / Affiche texte de signal) :
   - Lis toutes les lignes visibles sur l'image ET dans la légende (ignore logos, URLs, @canaux, promos).
   - Remplis action ("BUY" ou "SELL"), execution_kind ("MARKET" | "LIMIT" | "STOP" | "ZONE"), entry_min, entry_max (bornes si zone, prix unique si limit/stop, null si Market sans prix), sl, tp_targets[] et tp1..tp3.
   - Si un prix d'entrée unique explicite est donné sans plage, tu peux laisser setups = [] et remplir entry_min = entry_max.
5. Fusion image + légende : si certains niveaux (ex: SL ou TP) figurent dans la légende Telegram et d'autres sur l'image, combine-les proprement.`;

export const DEFAULT_BYOK_MODELS: Record<TelegramByokProvider, string> = {
  gemini: 'gemini-4-hydrogen',
  openai: 'gpt-4o-mini',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'google/gemini-2.5-flash',
  openai_compatible: 'gpt-4o-mini',
};

export const DEFAULT_BYOK_BASE_URLS: Record<TelegramByokProvider, string> = {
  gemini: '',
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  openai_compatible: '',
};

const OPENAI_TEXT_JSON_INSTRUCTION = `${TEXT_SIGNAL_SYSTEM_INSTRUCTION}

Retourne STRICTEMENT un objet JSON valide (sans texte ni bloc markdown autour) avec exactement ces clés :
{
  "is_valid_signal": boolean,
  "should_save_signal": boolean,
  "should_learn_format": boolean,
  "decision_reason": string,
  "rejection_reason": string,
  "symbol": string,
  "action": "BUY" | "SELL" | "",
  "execution_kind": "MARKET" | "LIMIT" | "STOP" | "ZONE",
  "entry_min": number | null,
  "entry_max": number | null,
  "sl": number | null,
  "tp1": number | null,
  "tp2": number | null,
  "tp3": number | null,
  "tp_targets": number[],
  "format_hints": {
    "buy_keywords": string[],
    "sell_keywords": string[],
    "sl_labels": string[],
    "tp_labels": string[],
    "entry_labels": string[],
    "agent_note": string
  },
  "confidence": number,
  "notes": string
}`;

const OPENAI_VISION_JSON_INSTRUCTION = `${VISION_SIGNAL_SYSTEM_INSTRUCTION}

Retourne STRICTEMENT un objet JSON valide (sans texte ni bloc markdown autour) avec exactement ces clés :
{
  "is_valid_signal": boolean,
  "should_save_signal": boolean,
  "image_kind": "chart" | "text_card" | "non_signal",
  "decision_reason": string,
  "rejection_reason": string,
  "symbol": string,
  "action": "BUY" | "SELL" | "",
  "execution_kind": "MARKET" | "LIMIT" | "STOP" | "ZONE",
  "entry_min": number | null,
  "entry_max": number | null,
  "sl": number | null,
  "tp1": number | null,
  "tp2": number | null,
  "tp3": number | null,
  "tp_targets": number[],
  "chart_current_price": number | null,
  "setups": [
    {
      "action": "BUY" | "SELL",
      "execution_kind": "MARKET" | "LIMIT" | "STOP",
      "entry_price": number,
      "sl": number | null,
      "tp1": number | null,
      "tp2": number | null,
      "tp3": number | null,
      "tp_targets": number[],
      "label": string
    }
  ],
  "confidence": number,
  "notes": string
}`;

export function buildEmptyInvalidSignal(reason: string): TelegramParsedSignal {
  return {
    is_valid_signal: false,
    rejection_reason: reason,
    should_save_signal: false,
    should_learn_format: false,
    decision_reason: reason,
    symbol: '',
    action: '',
    execution_kind: 'MARKET',
    entry_min: null,
    entry_max: null,
    sl: null,
    tp1: null,
    tp2: null,
    tp3: null,
    tp_targets: [],
    confidence: 0,
    notes: '',
  };
}

function toNullablePositiveNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractOrderedTpList(rawObj: Record<string, unknown>, action: 'BUY' | 'SELL' | ''): number[] {
  const candidates: number[] = [];
  const pushIfValid = (v: unknown) => {
    const n = toNullablePositiveNumber(v);
    if (n !== null && !candidates.some((existing) => Math.abs(existing - n) <= 1e-6)) {
      candidates.push(n);
    }
  };
  if (Array.isArray(rawObj.tp_targets)) {
    for (const item of rawObj.tp_targets) pushIfValid(item);
  }
  for (let i = 1; i <= 20; i++) {
    if (rawObj[`tp${i}`] !== undefined) pushIfValid(rawObj[`tp${i}`]);
  }
  if (action === 'BUY') {
    candidates.sort((a, b) => a - b);
  } else if (action === 'SELL') {
    candidates.sort((a, b) => b - a);
  }
  return candidates.slice(0, 20);
}

export function normalizeTextParsedSignal(
  parsed: Record<string, unknown>,
  defaultNotes = '',
  rawText?: string
): TelegramParsedSignal {
  const isValidFlag = Boolean(parsed.is_valid_signal);
  const explicitSaveFlag =
    parsed.should_save_signal === undefined ? isValidFlag : Boolean(parsed.should_save_signal);
  const explicitLearnFlag =
    parsed.should_learn_format === undefined ? true : Boolean(parsed.should_learn_format);
  const rawAction = String(parsed.action || '').trim().toUpperCase();
  const action: 'BUY' | 'SELL' | '' =
    rawAction === 'BUY' || rawAction.includes('BUY') || rawAction.includes('LONG')
      ? 'BUY'
      : rawAction === 'SELL' || rawAction.includes('SELL') || rawAction.includes('SHORT')
        ? 'SELL'
        : '';

  const rawKind = String(parsed.execution_kind || 'MARKET').trim().toUpperCase();
  const executionKind: 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE' =
    rawKind === 'ZONE' || rawKind === 'LIMIT' || rawKind === 'STOP' ? rawKind : 'MARKET';

  const normSym = normalizeTradingSymbol(String(parsed.symbol || ''));
  const entryMin = toNullablePositiveNumber(parsed.entry_min);
  const entryMax = toNullablePositiveNumber(parsed.entry_max);
  const sl = toNullablePositiveNumber(parsed.sl);
  const orderedTps = extractOrderedTpList(parsed, action);

  const finalValid = isValidFlag && explicitSaveFlag && Boolean(normSym) && Boolean(action);
  const decisionReason = String(
    parsed.decision_reason ||
      (finalValid
        ? 'Signal valide retenu par l’agent IA pour enregistrement.'
        : parsed.rejection_reason || 'Message ignoré par décision de l’agent IA.')
  );
  const rejectionReason = !finalValid
    ? String(
        parsed.rejection_reason ||
          parsed.decision_reason ||
          (!normSym || !action
            ? 'Symbole ou direction (BUY/SELL) manquant dans le message.'
            : 'Message non retenu par l’agent IA.')
      )
    : '';

  const rawHints =
    parsed.format_hints && typeof parsed.format_hints === 'object'
      ? (parsed.format_hints as Record<string, unknown>)
      : null;
  const formatHints: Partial<SignalFormatRules> | undefined = rawHints
    ? {
        buy_keywords: sanitizeKeywordList(rawHints.buy_keywords),
        sell_keywords: sanitizeKeywordList(rawHints.sell_keywords),
        sl_labels: sanitizeKeywordList(rawHints.sl_labels),
        tp_labels: sanitizeKeywordList(rawHints.tp_labels),
        entry_labels: sanitizeKeywordList(rawHints.entry_labels),
        agent_note: rawHints.agent_note ? String(rawHints.agent_note).slice(0, 240) : undefined,
      }
    : undefined;

  const ipdaCompact = buildCompactIpdaPayload({
    rawText,
    isValidSignal: finalValid,
    symbol: normSym,
    action,
    entryMin,
    entryMax: entryMax ?? entryMin,
    sl,
    tpTargets: orderedTps,
    ipda:
      parsed.ipda && typeof parsed.ipda === 'object'
        ? (parsed.ipda as Record<string, unknown>)
        : undefined,
  });

  return {
    is_valid_signal: finalValid,
    rejection_reason: rejectionReason,
    should_save_signal: finalValid,
    should_learn_format: finalValid ? explicitLearnFlag : false,
    decision_reason: decisionReason,
    format_hints: formatHints,
    symbol: normSym,
    action,
    execution_kind:
      entryMin !== null && entryMax !== null && Math.abs(entryMax - entryMin) > 1e-6
        ? 'ZONE'
        : executionKind,
    entry_min: entryMin,
    entry_max: entryMax ?? entryMin,
    sl,
    tp1: orderedTps[0] ?? null,
    tp2: orderedTps[1] ?? null,
    tp3: orderedTps[2] ?? null,
    tp_targets: orderedTps,
    ipda: ipdaCompact,
    confidence: Math.min(1, Math.max(0, Number(parsed.confidence ?? (finalValid ? 0.85 : 0.1)))),
    notes: String(parsed.notes || defaultNotes),
  };
}

export function normalizeVisionParsedSignal(rawObj: Record<string, unknown>): TelegramParsedSignal {
  const isValidFlag = Boolean(rawObj.is_valid_signal);
  const explicitSaveFlag =
    rawObj.should_save_signal === undefined ? isValidFlag : Boolean(rawObj.should_save_signal);
  const rawImageKind = String(rawObj.image_kind || '').trim().toLowerCase();
  const normSym = normalizeTradingSymbol(String(rawObj.symbol || ''));
  const chartCurrentPrice = toNullablePositiveNumber(rawObj.chart_current_price);

  const rawSetups = Array.isArray(rawObj.setups) ? rawObj.setups : [];
  const parsedSetups: TelegramChartSetup[] = [];

  for (let i = 0; i < rawSetups.length; i++) {
    const s = rawSetups[i] as Record<string, unknown>;
    const rawAct = String(s.action || '').trim().toUpperCase();
    const act: 'BUY' | 'SELL' | '' =
      rawAct.includes('BUY') || rawAct.includes('LONG')
        ? 'BUY'
        : rawAct.includes('SELL') || rawAct.includes('SHORT')
          ? 'SELL'
          : '';
    const entry = toNullablePositiveNumber(s.entry_price);
    if (!act || entry === null) continue;

    const orderedTps = extractOrderedTpList(s, act);

    let slVal = toNullablePositiveNumber(s.sl);
    if (slVal !== null && chartCurrentPrice !== null) {
      if (act === 'BUY' && entry < chartCurrentPrice && slVal > entry && slVal < chartCurrentPrice) {
        const swappedEntry = slVal;
        slVal = entry;
        parsedSetups.push({
          action: act,
          execution_kind: 'LIMIT',
          entry_price: swappedEntry,
          sl: slVal,
          tp1: orderedTps[0] ?? null,
          tp2: orderedTps[1] ?? null,
          tp3: orderedTps[2] ?? null,
          tp_targets: orderedTps,
          label: String(s.label || `Zone ${parsedSetups.length + 1}`).trim().slice(0, 48),
        });
        continue;
      }
      if (act === 'SELL' && entry > chartCurrentPrice && slVal < entry && slVal > chartCurrentPrice) {
        const swappedEntry = slVal;
        slVal = entry;
        parsedSetups.push({
          action: act,
          execution_kind: 'LIMIT',
          entry_price: swappedEntry,
          sl: slVal,
          tp1: orderedTps[0] ?? null,
          tp2: orderedTps[1] ?? null,
          tp3: orderedTps[2] ?? null,
          tp_targets: orderedTps,
          label: String(s.label || `Zone ${parsedSetups.length + 1}`).trim().slice(0, 48),
        });
        continue;
      }
    }

    const rawKind = String(s.execution_kind || 'LIMIT').trim().toUpperCase();
    let execKind: 'MARKET' | 'LIMIT' | 'STOP' =
      rawKind === 'MARKET' || rawKind === 'STOP' ? rawKind : 'LIMIT';

    if (chartCurrentPrice !== null) {
      if (act === 'BUY') {
        execKind = entry < chartCurrentPrice ? 'LIMIT' : 'STOP';
      } else {
        execKind = entry > chartCurrentPrice ? 'LIMIT' : 'STOP';
      }
    }

    parsedSetups.push({
      action: act,
      execution_kind: execKind,
      entry_price: entry,
      sl: slVal,
      tp1: orderedTps[0] ?? null,
      tp2: orderedTps[1] ?? null,
      tp3: orderedTps[2] ?? null,
      tp_targets: orderedTps,
      label: String(s.label || `Zone ${parsedSetups.length + 1}`).trim().slice(0, 48),
    });
  }

  // Root-level fields (especially important for text-card signal images with ZONE or MARKET orders)
  const rawRootAction = String(rawObj.action || '').trim().toUpperCase();
  const rootAction: 'BUY' | 'SELL' | '' =
    rawRootAction.includes('BUY') || rawRootAction.includes('LONG')
      ? 'BUY'
      : rawRootAction.includes('SELL') || rawRootAction.includes('SHORT')
        ? 'SELL'
        : '';
  const rootKindRaw = String(rawObj.execution_kind || '').trim().toUpperCase();
  const rootExecKind: 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE' =
    rootKindRaw === 'ZONE' || rootKindRaw === 'LIMIT' || rootKindRaw === 'STOP' || rootKindRaw === 'MARKET'
      ? rootKindRaw
      : 'MARKET';
  const rootEntryMin = toNullablePositiveNumber(rawObj.entry_min);
  const rootEntryMax = toNullablePositiveNumber(rawObj.entry_max);
  const rootSl = toNullablePositiveNumber(rawObj.sl);
  const rootTps = rootAction ? extractOrderedTpList(rawObj, rootAction) : [];

  const hasChartSetups = parsedSetups.length > 0 && !(rawImageKind === 'text_card' && rootExecKind === 'ZONE');
  const hasRootTextCardSignal =
    Boolean(normSym) && Boolean(rootAction) && (rootSl !== null || rootTps.length > 0);

  const finalValid = isValidFlag && explicitSaveFlag && Boolean(normSym) && (hasChartSetups || hasRootTextCardSignal);
  const primary = parsedSetups[0];
  const allEntries = parsedSetups.map((s) => s.entry_price);

  const imageKind: 'chart' | 'text_card' | 'non_signal' = !finalValid
    ? 'non_signal'
    : rawImageKind === 'text_card' || (!hasChartSetups && hasRootTextCardSignal)
      ? 'text_card'
      : 'chart';

  const decisionReason = String(
    rawObj.decision_reason ||
      (finalValid
        ? imageKind === 'text_card'
          ? 'Carte texte de signal retenue par l’agent Vision.'
          : 'Graphique MT5/TradingView retenu par l’agent Vision.'
        : rawObj.rejection_reason || 'Image ignorée par l’agent Vision.')
  );
  const rejectionReason = finalValid
    ? ''
    : String(
        rawObj.rejection_reason ||
          rawObj.decision_reason ||
          (!normSym || (!hasChartSetups && !hasRootTextCardSignal)
            ? 'Aucun setup exploitable (symbole, direction et SL/TP) détecté sur cette image.'
            : 'Image non reconnue comme un signal de trading.')
      );

  if (hasChartSetups && primary) {
    return {
      is_valid_signal: finalValid,
      rejection_reason: rejectionReason,
      should_save_signal: finalValid,
      should_learn_format: false,
      decision_reason: decisionReason,
      image_kind: imageKind,
      symbol: normSym,
      action: primary.action,
      execution_kind: primary.execution_kind,
      entry_min: allEntries.length > 0 ? Math.min(...allEntries) : null,
      entry_max: allEntries.length > 0 ? Math.max(...allEntries) : null,
      sl: primary.sl,
      tp1: primary.tp1,
      tp2: primary.tp2,
      tp3: primary.tp3,
      tp_targets: primary.tp_targets ?? getParsedTpTargets(primary),
      chart_current_price: chartCurrentPrice,
      setups: parsedSetups,
      confidence: Math.min(1, Math.max(0, Number(rawObj.confidence ?? (finalValid ? 0.9 : 0.1)))),
      notes: String(rawObj.notes || ''),
    };
  }

  return {
    is_valid_signal: finalValid,
    rejection_reason: rejectionReason,
    should_save_signal: finalValid,
    should_learn_format: false,
    decision_reason: decisionReason,
    image_kind: imageKind,
    symbol: normSym,
    action: rootAction,
    execution_kind:
      rootEntryMin !== null && rootEntryMax !== null && Math.abs(rootEntryMax - rootEntryMin) > 1e-6
        ? 'ZONE'
        : rootExecKind,
    entry_min: rootEntryMin,
    entry_max: rootEntryMax ?? rootEntryMin,
    sl: rootSl,
    tp1: rootTps[0] ?? null,
    tp2: rootTps[1] ?? null,
    tp3: rootTps[2] ?? null,
    tp_targets: rootTps,
    chart_current_price: chartCurrentPrice,
    confidence: Math.min(1, Math.max(0, Number(rawObj.confidence ?? (finalValid ? 0.9 : 0.1)))),
    notes: String(rawObj.notes || ''),
  };
}

export function normalizeManualVisualExpectedSignal(params: {
  imageKind: TelegramVisualExampleKind;
  input: Record<string, unknown>;
  visualNotes?: string;
}): TelegramParsedSignal {
  const { imageKind, input, visualNotes } = params;
  const cleanNotes = String(visualNotes || input.notes || '').trim().slice(0, 300);

  if (imageKind === 'non_signal') {
    const reason = String(
      input.rejection_reason ||
        input.decision_reason ||
        cleanNotes ||
        'Contre-exemple hors-signal entraîné manuellement (bilan, pub ou capture non exploitable).'
    ).trim();
    return {
      is_valid_signal: false,
      should_save_signal: false,
      should_learn_format: false,
      image_kind: 'non_signal',
      decision_reason: reason,
      rejection_reason: reason,
      symbol: '',
      action: '',
      execution_kind: 'MARKET',
      entry_min: null,
      entry_max: null,
      sl: null,
      tp1: null,
      tp2: null,
      tp3: null,
      tp_targets: [],
      setups: [],
      chart_current_price: null,
      confidence: 1,
      notes: cleanNotes || reason,
    };
  }

  const normSym = normalizeTradingSymbol(String(input.symbol || ''));
  if (!normSym) {
    throw new Error('Veuillez indiquer le symbole MT5 / Deriv attendu (ex: XAUUSD, Boom 1000 Index).');
  }

  const rawAct = String(input.action || '').trim().toUpperCase();
  const action: 'BUY' | 'SELL' | '' =
    rawAct === 'BUY' || rawAct === 'LONG' ? 'BUY' : rawAct === 'SELL' || rawAct === 'SHORT' ? 'SELL' : '';
  if (!action) {
    throw new Error('Veuillez sélectionner la direction attendue (BUY ou SELL).');
  }

  const chartCurrentPrice = toNullablePositiveNumber(input.chart_current_price);
  const rawKind = String(input.execution_kind || 'MARKET').trim().toUpperCase();
  let execKind: 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE' =
    rawKind === 'ZONE' || rawKind === 'LIMIT' || rawKind === 'STOP' || rawKind === 'MARKET'
      ? rawKind
      : 'MARKET';

  let entryMin = toNullablePositiveNumber(input.entry_min);
  let entryMax = toNullablePositiveNumber(input.entry_max);
  if (entryMin !== null && entryMax !== null && entryMin > entryMax) {
    const tmp = entryMin;
    entryMin = entryMax;
    entryMax = tmp;
  }
  if (entryMin !== null && entryMax === null) entryMax = entryMin;
  if (entryMax !== null && entryMin === null) entryMin = entryMax;
  if (entryMin !== null && entryMax !== null && Math.abs(entryMax - entryMin) > 1e-6) {
    execKind = 'ZONE';
  }

  const sl = toNullablePositiveNumber(input.sl);
  const tpTargets = extractOrderedTpList(input, action);

  const parsedSetups: TelegramChartSetup[] = [];
  if (Array.isArray(input.setups)) {
    for (const rawSetup of input.setups) {
      if (!rawSetup || typeof rawSetup !== 'object') continue;
      const s = rawSetup as Record<string, unknown>;
      const sRawAct = String(s.action || action).trim().toUpperCase();
      const sAct: 'BUY' | 'SELL' = sRawAct === 'SELL' ? 'SELL' : 'BUY';
      const sEntry = toNullablePositiveNumber(s.entry_price);
      if (sEntry === null) continue;
      const sSl = toNullablePositiveNumber(s.sl) ?? sl;
      const sTps = extractOrderedTpList(s, sAct);
      const effectiveSTps = sTps.length > 0 ? sTps : tpTargets;
      const sRawKind = String(s.execution_kind || (execKind === 'ZONE' ? 'LIMIT' : execKind))
        .trim()
        .toUpperCase();
      const sKind: 'MARKET' | 'LIMIT' | 'STOP' =
        sRawKind === 'MARKET' || sRawKind === 'STOP' ? sRawKind : 'LIMIT';
      parsedSetups.push({
        action: sAct,
        execution_kind: sKind,
        entry_price: sEntry,
        sl: sSl,
        tp1: effectiveSTps[0] ?? null,
        tp2: effectiveSTps[1] ?? null,
        tp3: effectiveSTps[2] ?? null,
        tp_targets: effectiveSTps,
        label: String(s.label || `Zone ${parsedSetups.length + 1}`).trim().slice(0, 48),
      });
    }
  }

  const finalSetups =
    imageKind === 'chart' && parsedSetups.length === 0 && entryMin !== null
      ? [
          {
            action,
            execution_kind: (execKind === 'ZONE' ? 'LIMIT' : execKind) as 'MARKET' | 'LIMIT' | 'STOP',
            entry_price: entryMin,
            sl,
            tp1: tpTargets[0] ?? null,
            tp2: tpTargets[1] ?? null,
            tp3: tpTargets[2] ?? null,
            tp_targets: tpTargets,
            label: 'Zone principale',
          },
        ]
      : parsedSetups;

  return {
    is_valid_signal: true,
    should_save_signal: true,
    should_learn_format: false,
    image_kind: imageKind,
    decision_reason:
      cleanNotes ||
      (imageKind === 'text_card'
        ? 'Carte texte de signal calibrée manuellement.'
        : 'Graphique MT5/TradingView calibré manuellement.'),
    rejection_reason: '',
    symbol: normSym,
    action,
    execution_kind: execKind,
    entry_min: entryMin,
    entry_max: entryMax,
    sl,
    tp1: tpTargets[0] ?? null,
    tp2: tpTargets[1] ?? null,
    tp3: tpTargets[2] ?? null,
    tp_targets: tpTargets,
    chart_current_price: chartCurrentPrice,
    setups: finalSetups,
    confidence: 1,
    notes: cleanNotes || `Référence visuelle ${normSym} ${action}`,
  };
}

function buildExpectedVisionJsonForFewShot(ex: TelegramVisionFewShotExample): string {
  const sig = ex.expectedSignal;
  const tpTargets = getParsedTpTargets(sig);
  const setups = Array.isArray(sig.setups) ? sig.setups : [];
  const obj = {
    is_valid_signal: Boolean(sig.is_valid_signal && ex.imageKind !== 'non_signal'),
    should_save_signal: Boolean(sig.is_valid_signal && ex.imageKind !== 'non_signal'),
    image_kind: ex.imageKind,
    decision_reason:
      sig.decision_reason ||
      ex.visualNotes ||
      (ex.imageKind === 'non_signal' ? 'Capture hors-signal à ignorer.' : 'Signal visuel valide.'),
    rejection_reason:
      ex.imageKind === 'non_signal'
        ? sig.rejection_reason || ex.visualNotes || 'Capture hors-signal.'
        : '',
    symbol: sig.symbol || '',
    action: sig.action || '',
    execution_kind: sig.execution_kind || 'MARKET',
    entry_min: sig.entry_min ?? null,
    entry_max: sig.entry_max ?? sig.entry_min ?? null,
    sl: sig.sl ?? null,
    tp1: tpTargets[0] ?? sig.tp1 ?? null,
    tp2: tpTargets[1] ?? sig.tp2 ?? null,
    tp3: tpTargets[2] ?? sig.tp3 ?? null,
    tp_targets: tpTargets,
    chart_current_price: sig.chart_current_price ?? null,
    setups: setups.map((s) => ({
      action: s.action,
      execution_kind: s.execution_kind,
      entry_price: s.entry_price,
      sl: s.sl ?? null,
      tp1: s.tp1 ?? null,
      tp2: s.tp2 ?? null,
      tp3: s.tp3 ?? null,
      tp_targets: s.tp_targets ?? getParsedTpTargets(s),
      label: s.label || 'Zone 1',
    })),
    confidence: 1,
    notes: sig.notes || ex.visualNotes || '',
  };
  return JSON.stringify(obj);
}

function buildFewShotExampleUserPrompt(ex: TelegramVisionFewShotExample, idx: number): string {
  const scopeLabel = ex.channelId
    ? `Canal ${ex.channelLabel || `#${ex.channelId}`}`
    : 'Portée Globale';
  const kindLabel =
    ex.imageKind === 'non_signal'
      ? 'Contre-exemple Hors-Signal'
      : ex.imageKind === 'text_card'
        ? 'Carte Texte de Signal'
        : 'Graphique MT5 / TradingView';
  const parts = [
    `[EXEMPLE VISUEL APPRIS #${idx + 1} · ${scopeLabel} · ${kindLabel}]`,
    ex.visualNotes?.trim() ? `Règle de lecture visuelle de l'utilisateur : ${ex.visualNotes.trim()}` : '',
    ex.captionSample?.trim()
      ? `Légende Telegram associée à cet exemple : ${ex.captionSample.trim().slice(0, 600)}`
      : '',
    'Applique exactement cette convention visuelle et retourne le JSON de référence attendu.',
  ].filter(Boolean);
  return parts.join('\n');
}

function buildVisualRulesPreamble(
  examples: TelegramVisionFewShotExample[] | undefined,
  includeExpectedJson = false
): string {
  if (!examples || examples.length === 0) return '';
  const lines = examples.map((ex, idx) => {
    const scope = ex.channelId ? `Canal ${ex.channelLabel || `#${ex.channelId}`}` : 'Global';
    const note = ex.visualNotes?.trim() ? `Règle : ${ex.visualNotes.trim()}` : '';
    const summary =
      ex.imageKind === 'non_signal'
        ? `Hors-signal à rejeter (${ex.expectedSignal.rejection_reason || 'non-signal'})`
        : `${ex.expectedSignal.symbol} ${ex.expectedSignal.action} (${ex.expectedSignal.execution_kind}) · Entrée ${
            ex.expectedSignal.entry_min ?? 'Marché'
          } · SL ${ex.expectedSignal.sl ?? '—'} · TP ${getParsedTpTargets(ex.expectedSignal).join('/') || '—'}`;
    const base = `- Exemple #${idx + 1} [${scope} · ${ex.imageKind}] : ${summary}${note ? ` | ${note}` : ''}`;
    return includeExpectedJson ? `${base}\n  JSON attendu : ${buildExpectedVisionJsonForFewShot(ex)}` : base;
  });
  return `\n\n[MÉMOIRE VISUELLE APPRISE POUR CE CANAL / STYLE]\nInspire-toi en priorité de ces exemples corrigés par le trader pour interpréter les couleurs, zones, axes de prix, symboles Deriv/Forex et contre-exemples :\n${lines.join('\n')}`;
}

function extractJsonObjectFromResponse(raw: string): Record<string, unknown> {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('Réponse vide renvoyée par le fournisseur BYOK.');
  }
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(withoutFences) as Record<string, unknown>;
  } catch {
    const start = withoutFences.indexOf('{');
    const end = withoutFences.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(withoutFences.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Réponse JSON invalide renvoyée par le fournisseur BYOK.');
  }
}

export function resolveOpenAiCompatibleEndpoint(
  provider: TelegramByokProvider,
  customBaseUrl?: string
): string {
  const raw =
    provider === 'openai_compatible'
      ? String(customBaseUrl || '').trim()
      : String(customBaseUrl || DEFAULT_BYOK_BASE_URLS[provider] || '').trim();
  if (!raw) {
    throw new Error('URL de base OpenAI-compatible requise.');
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('URL de base BYOK invalide (ex: https://api.openai.com/v1).');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Protocole URL BYOK non supporté (utilisez https://).');
  }
  return parsed.toString().replace(/\/+$/, '');
}

async function callOpenAiCompatibleChat(params: {
  provider: TelegramByokProvider;
  apiKey: string;
  model: string;
  baseUrl?: string;
  messages: Array<Record<string, unknown>>;
  requireJson?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const cleanKey = String(params.apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Clé API BYOK manquante.');
  }
  const cleanModel = String(params.model || DEFAULT_BYOK_MODELS[params.provider] || '').trim();
  if (!cleanModel) {
    throw new Error('Nom de modèle BYOK manquant.');
  }
  const endpointBase = resolveOpenAiCompatibleEndpoint(params.provider, params.baseUrl);
  const url = endpointBase.endsWith('/chat/completions')
    ? endpointBase
    : `${endpointBase}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cleanKey}`,
  };
  if (params.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://account-manager-mam.local';
    headers['X-Title'] = 'Account Manager MAM';
  }

  const doPost = async (withJsonFormat: boolean) => {
    const bodyObj: Record<string, unknown> = {
      model: cleanModel,
      temperature: 0,
      messages: params.messages,
    };
    if (withJsonFormat) {
      bodyObj.response_format = { type: 'json_object' };
    }
    const resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(params.timeoutMs ?? 25_000),
    });
    const textBody = await resp.text();
    let jsonBody: {
      error?: { message?: string } | string;
      choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    } = {};
    try {
      jsonBody = JSON.parse(textBody);
    } catch {
      jsonBody = {};
    }
    return { resp, textBody, jsonBody };
  };

  let attempt = await doPost(Boolean(params.requireJson));
  if (!attempt.resp.ok && params.requireJson && attempt.resp.status === 400) {
    const errTxt = typeof attempt.jsonBody.error === 'string'
      ? attempt.jsonBody.error
      : attempt.jsonBody.error?.message || attempt.textBody;
    if (/response_format|json_object/i.test(errTxt)) {
      attempt = await doPost(false);
    }
  }

  if (!attempt.resp.ok) {
    const rawErr =
      typeof attempt.jsonBody.error === 'string'
        ? attempt.jsonBody.error
        : attempt.jsonBody.error?.message || `HTTP ${attempt.resp.status}`;
    if (attempt.resp.status === 401 || attempt.resp.status === 403) {
      throw new Error(`Clé API BYOK (${params.provider}) refusée ou invalide : ${rawErr}`);
    }
    if (attempt.resp.status === 429) {
      throw new Error(`Quota / limite de requêtes BYOK (${params.provider}) atteint : ${rawErr}`);
    }
    throw new Error(`Erreur BYOK (${params.provider} · ${cleanModel}) : ${rawErr}`);
  }

  const msgContent = attempt.jsonBody.choices?.[0]?.message?.content;
  if (typeof msgContent === 'string') return msgContent.trim();
  if (Array.isArray(msgContent)) {
    return msgContent
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  }
  return '';
}

export function isTelegramManagementNoiseText(rawText: string): boolean {
  const clean = stripDecorativeChars(rawText).trim();
  if (!clean) return false;
  return /\b(?:tp\s*(?:[1-9]\d?)?\s*(?:hit|touch[eé]|reached|done|validated|smash(?:ed)?)|all\s+tp\s+hit|close\s+(?:half|partial|all|positions?)|move\s+sl\s+to\s+(?:be|breakeven|entry)|set\s+be|breakeven|profit\s+booked|bilan\s+du\s+jour)\b/i.test(
    clean
  );
}

export function parseTelegramSignalWithLocalParser(
  rawText: string,
  formatHints?: Partial<SignalFormatRules>
): TelegramParsedSignal {
  const cleanText = String(rawText || '').trim();
  if (!cleanText || cleanText.length < 6) {
    return buildEmptyInvalidSignal('Message trop court pour contenir un signal de trading.');
  }

  const pre = preAnalyzeTelegramMessageContent(cleanText, formatHints);
  const local = extractSignalLocallyFromText(cleanText, formatHints);
  const hasCompleteNewSetup =
    local !== null &&
    local.parsed.is_valid_signal &&
    local.parsed.sl !== null &&
    getParsedTpTargets(local.parsed).length > 0;

  if ((pre.isPureManagementUpdate || isTelegramManagementNoiseText(cleanText)) && !hasCompleteNewSetup) {
    return buildEmptyInvalidSignal(
      'Message de suivi ou bilan (TP atteint, clôture partielle ou mise à breakeven) — aucun nouvel ordre.'
    );
  }

  if (!local || !local.parsed.is_valid_signal) {
    return buildEmptyInvalidSignal(
      'Aucun nouveau signal exploitable détecté après pré-analyse multi-ligne (symbole, direction BUY/SELL et SL/TP requis).'
    );
  }

  const ipdaCompact = buildCompactIpdaPayload({
    rawText: cleanText,
    isValidSignal: true,
    symbol: local.parsed.symbol,
    action: local.parsed.action,
    entryMin: local.parsed.entry_min,
    entryMax: local.parsed.entry_max,
    sl: local.parsed.sl,
    tpTargets: getParsedTpTargets(local.parsed),
  });

  return {
    ...local.parsed,
    ipda: ipdaCompact,
    notes: `Extraction rapide Node.js/IPDA (${pre.keptLines}/${pre.totalLines} ligne(s) utile(s))`,
  };
}

export async function parseTelegramSignalWithGemini(
  rawText: string,
  options?: { apiKey?: string; model?: string }
): Promise<TelegramParsedSignal> {
  const cleanText = String(rawText || '').trim();
  if (!cleanText || cleanText.length < 6) {
    return buildEmptyInvalidSignal('Message trop court pour contenir un signal de trading.');
  }

  const ai = getGeminiClient(options?.apiKey);
  const modelName = options?.model?.trim() || 'gemini-4-hydrogen';

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      is_valid_signal: {
        type: Type.BOOLEAN,
        description: 'Vrai uniquement si le message est un nouveau signal de trading exploitable.',
      },
      should_save_signal: {
        type: Type.BOOLEAN,
        description: "Décision explicite de l'agent IA : true pour enregistrer/exécuter le signal, false pour l'ignorer.",
      },
      should_learn_format: {
        type: Type.BOOLEAN,
        description: "true si le format structurel mérite d'être enregistré/entraîné pour réutilisation.",
      },
      decision_reason: {
        type: Type.STRING,
        description: "Justification courte en français de la décision de l'agent.",
      },
      rejection_reason: {
        type: Type.STRING,
        description: 'Raison en français si is_valid_signal est faux, sinon chaîne vide.',
      },
      symbol: {
        type: Type.STRING,
        description: 'Symbole MT5 normalisé (ex: XAUUSD, EURUSD, NAS100, BTCUSD).',
      },
      action: {
        type: Type.STRING,
        description: 'BUY ou SELL (ou chaîne vide si invalide).',
      },
      execution_kind: {
        type: Type.STRING,
        description: 'MARKET, LIMIT, STOP ou ZONE.',
      },
      entry_min: {
        type: Type.NUMBER,
        nullable: true,
        description: "Prix d'entrée minimal (ou prix unique).",
      },
      entry_max: {
        type: Type.NUMBER,
        nullable: true,
        description: "Prix d'entrée maximal (ou prix unique).",
      },
      sl: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Prix du Stop Loss unique.',
      },
      tp1: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Take Profit 1.',
      },
      tp2: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Take Profit 2.',
      },
      tp3: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Take Profit 3.',
      },
      tp_targets: {
        type: Type.ARRAY,
        items: { type: Type.NUMBER },
        description: 'Liste ordonnée complète de tous les Take Profits du signal (TP1, TP2, TP3, TP4, TP5, TP6, etc.).',
      },
      format_hints: {
        type: Type.OBJECT,
        description: 'Indices lexicaux appris par l’agent pour ce format (mots-clés BUY/SELL/SL/TP/Entrée).',
        properties: {
          buy_keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
          sell_keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
          sl_labels: { type: Type.ARRAY, items: { type: Type.STRING } },
          tp_labels: { type: Type.ARRAY, items: { type: Type.STRING } },
          entry_labels: { type: Type.ARRAY, items: { type: Type.STRING } },
          agent_note: { type: Type.STRING },
        },
      },
      confidence: {
        type: Type.NUMBER,
        description: 'Score de confiance entre 0 et 1.',
      },
      notes: {
        type: Type.STRING,
        description: 'Remarque courte en français sur le signal extrait.',
      },
    },
    required: [
      'is_valid_signal',
      'should_save_signal',
      'should_learn_format',
      'decision_reason',
      'rejection_reason',
      'symbol',
      'action',
      'execution_kind',
      'confidence',
      'notes',
    ],
  };

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: `Analyse ce message Telegram :\n\n${cleanText.slice(0, 4000)}`,
        config: {
          systemInstruction: TEXT_SIGNAL_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema,
          ...(modelName.includes('gemini-4') || modelName.includes('gemini-3') || modelName.includes('gemini-2.5')
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });

      const rawJson = (response.text ?? '').trim();
      if (!rawJson) {
        throw new Error('Réponse vide renvoyée par Gemini AI.');
      }

      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      return normalizeTextParsedSignal(parsed, `Analysé par Gemini (${modelName})`, cleanText);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/API_KEY_INVALID|PERMISSION_DENIED|NOT_FOUND|RESOURCE_EXHAUSTED|400|403|404|429/i.test(msg)) {
        throw normalizeGeminiError(err);
      }
      if (attempt < 2) {
        await sleep(500 * Math.pow(2, attempt));
      }
    }
  }

  throw normalizeGeminiError(lastErr);
}

export async function parseTelegramImageSignalWithGemini(params: {
  imageBase64: string;
  mimeType: string;
  captionText?: string;
  apiKey?: string;
  model?: string;
  fewShotExamples?: TelegramVisionFewShotExample[];
}): Promise<TelegramParsedSignal> {
  const cleanB64 = String(params.imageBase64 || '').replace(/\s+/g, '');
  const cleanMime = String(params.mimeType || 'image/jpeg').trim();
  const caption = String(params.captionText || '').trim();
  const fewShot = (params.fewShotExamples || []).slice(0, 3);

  if (!cleanB64) {
    return buildEmptyInvalidSignal('Image manquante ou vide.');
  }

  const ai = getGeminiClient(params.apiKey);
  const modelName = params.model?.trim() || 'gemini-4-hydrogen';

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      is_valid_signal: {
        type: Type.BOOLEAN,
        description: 'Vrai uniquement si l’image (graphique ou carte texte) montre un signal exploitable.',
      },
      should_save_signal: {
        type: Type.BOOLEAN,
        description: "Décision explicite : true pour enregistrer/exécuter le signal, false pour l'ignorer.",
      },
      image_kind: {
        type: Type.STRING,
        description: 'chart (graphique MT5/TradingView), text_card (carte/affiche texte de signal) ou non_signal.',
      },
      decision_reason: {
        type: Type.STRING,
        description: 'Justification courte en français de la décision.',
      },
      rejection_reason: {
        type: Type.STRING,
        description: 'Raison en français si is_valid_signal est faux, sinon chaîne vide.',
      },
      symbol: {
        type: Type.STRING,
        description: 'Symbole MT5 normalisé (ex: XAUUSD, EURUSD, NAS100, Volatility 75 Index, Boom 1000 Index, Step Index).',
      },
      action: {
        type: Type.STRING,
        description: 'BUY ou SELL (ou chaîne vide si invalide).',
      },
      execution_kind: {
        type: Type.STRING,
        description: 'MARKET, LIMIT, STOP ou ZONE.',
      },
      entry_min: {
        type: Type.NUMBER,
        nullable: true,
        description: "Prix d'entrée minimal (ou prix unique), null si MARKET sans prix.",
      },
      entry_max: {
        type: Type.NUMBER,
        nullable: true,
        description: "Prix d'entrée maximal (ou prix unique), null si MARKET sans prix.",
      },
      sl: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Prix du Stop Loss principal.',
      },
      tp1: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Take Profit 1 si visible, sinon null.',
      },
      tp2: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Take Profit 2 si visible, sinon null.',
      },
      tp3: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Take Profit 3 si visible, sinon null.',
      },
      tp_targets: {
        type: Type.ARRAY,
        items: { type: Type.NUMBER },
        description: 'Liste ordonnée complète des Take Profits (TP1..TPN).',
      },
      chart_current_price: {
        type: Type.NUMBER,
        nullable: true,
        description: 'Prix actuel visible sur le graphique (axe droit ou cotation en haut), null sur carte texte.',
      },
      setups: {
        type: Type.ARRAY,
        description: 'Liste de chaque zone / ordre indépendant identifié sur un graphique MT5/TradingView (vide si non applicable sur carte texte).',
        items: {
          type: Type.OBJECT,
          properties: {
            action: {
              type: Type.STRING,
              description: 'BUY ou SELL.',
            },
            execution_kind: {
              type: Type.STRING,
              description: 'MARKET, LIMIT ou STOP.',
            },
            entry_price: {
              type: Type.NUMBER,
              description: "Prix d'entrée exact lu sur l'axe du graphique.",
            },
            sl: {
              type: Type.NUMBER,
              nullable: true,
              description: 'Prix du Stop Loss associé à cette zone.',
            },
            tp1: {
              type: Type.NUMBER,
              nullable: true,
              description: 'Take Profit 1 si visible, sinon null.',
            },
            tp2: {
              type: Type.NUMBER,
              nullable: true,
              description: 'Take Profit 2 si visible, sinon null.',
            },
            tp3: {
              type: Type.NUMBER,
              nullable: true,
              description: 'Take Profit 3 si visible, sinon null.',
            },
            tp_targets: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
              description: 'Liste ordonnée complète des Take Profits (TP1..TPN) si visibles.',
            },
            label: {
              type: Type.STRING,
              description: 'Libellé court en français de cette zone (ex: Zone 1 haute, Zone 2 basse).',
            },
          },
          required: ['action', 'execution_kind', 'entry_price'],
        },
      },
      confidence: {
        type: Type.NUMBER,
        description: 'Score de confiance entre 0 et 1.',
      },
      notes: {
        type: Type.STRING,
        description: 'Synthèse courte en français de ce qui est lu sur l’image.',
      },
    },
    required: ['is_valid_signal', 'should_save_signal', 'image_kind', 'rejection_reason', 'symbol', 'setups', 'confidence', 'notes'],
  };

  const promptText = caption
    ? `Analyse cette NOUVELLE image de signal Telegram (graphique MT5/TradingView OU carte texte de trading) et combine-la avec sa légende associée :\n\nLégende Telegram : ${caption.slice(0, 1500)}`
    : `Analyse cette NOUVELLE image de signal Telegram (graphique MT5/TradingView OU carte texte de trading) et extrais le(s) setup(s) complet(s) (symbole, direction, entrée/zone ou marché, SL et tous les TP).`;

  const imagePart = {
    inlineData: {
      mimeType: cleanMime,
      data: cleanB64,
    },
  };
  const textPart = { text: promptText };

  const contentsPayload =
    fewShot.length > 0
      ? [
          ...fewShot.flatMap((ex, idx) => [
            {
              role: 'user' as const,
              parts: [
                { inlineData: { mimeType: ex.mimeType, data: ex.imageBase64 } },
                { text: buildFewShotExampleUserPrompt(ex, idx) },
              ],
            },
            {
              role: 'model' as const,
              parts: [{ text: buildExpectedVisionJsonForFewShot(ex) }],
            },
          ]),
          {
            role: 'user' as const,
            parts: [imagePart, textPart],
          },
        ]
      : { parts: [imagePart, textPart] };

  const systemInstruction = `${VISION_SIGNAL_SYSTEM_INSTRUCTION}${buildVisualRulesPreamble(fewShot, false)}`;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: contentsPayload,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          ...(modelName.includes('gemini-4') || modelName.includes('gemini-3') || modelName.includes('gemini-2.5')
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });

      const rawJson = (response.text ?? '').trim();
      if (!rawJson) {
        throw new Error('Réponse vide renvoyée par Gemini Vision.');
      }

      const rawObj = JSON.parse(rawJson) as Record<string, unknown>;
      const normalized = normalizeVisionParsedSignal(rawObj);
      if (fewShot.length > 0) {
        normalized.visual_example_ids = fewShot.map((e) => e.id);
      }
      return normalized;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/API_KEY_INVALID|PERMISSION_DENIED|NOT_FOUND|RESOURCE_EXHAUSTED|400|403|404|429/i.test(msg)) {
        throw normalizeGeminiError(err);
      }
      if (attempt < 2) {
        await sleep(500 * Math.pow(2, attempt));
      }
    }
  }

  throw normalizeGeminiError(lastErr);
}

function splitLotAcrossOrders(totalLot: number, count: number): number[] {
  if (count <= 1) return [Number(Math.max(0.01, totalLot).toFixed(2))];
  const totalUnits = Math.max(count, Math.round(Math.max(0.01, totalLot) * 100));
  const baseUnits = Math.floor(totalUnits / count);
  const remainder = totalUnits % count;
  const lots: number[] = [];
  for (let i = 0; i < count; i++) {
    const units = baseUnits + (i < remainder ? 1 : 0);
    lots.push(Number((units / 100).toFixed(2)));
  }
  return lots;
}

function computeAutoTpFromSl(params: {
  action: 'BUY' | 'SELL';
  entryPrice: number;
  sl: number | null;
  rrRatio: number;
  minDelta: number;
  roundPrice: (v: number) => number;
}): number | null {
  const { action, entryPrice, sl, rrRatio, minDelta, roundPrice } = params;
  if (sl === null) return null;
  if (action === 'BUY') {
    const risk = entryPrice - sl;
    if (risk <= minDelta) return null;
    return roundPrice(entryPrice + risk * rrRatio);
  }
  const risk = sl - entryPrice;
  if (risk <= minDelta) return null;
  return roundPrice(entryPrice - risk * rrRatio);
}

export interface PlannedZoneBuildResult {
  orders: TelegramPlannedOrderPreview[];
  error: string | null;
}

export function buildTelegramPlannedOrders(params: {
  parsed: TelegramParsedSignal;
  masterLot: number;
  tpMode: TpMode;
  marketPrices: Record<string, MarketPrice>;
  autoTpRrRatio?: number;
  maxTpCount?: number;
}): PlannedZoneBuildResult {
  const { parsed, masterLot, tpMode, marketPrices } = params;
  const rawRr = Number(params.autoTpRrRatio ?? 2.0);
  const rrRatio = Number.isFinite(rawRr) ? Math.min(10, Math.max(0.5, Number(rawRr.toFixed(2)))) : 2.0;
  const rrDisplay = Number.isInteger(rrRatio) ? String(rrRatio) : rrRatio.toFixed(1).replace(/\.0$/, '');
  const rawMaxTp = Number(params.maxTpCount ?? 0);
  const effectiveMaxTp = Number.isFinite(rawMaxTp) && rawMaxTp > 0 ? Math.min(20, Math.floor(rawMaxTp)) : 0;

  if (!parsed.is_valid_signal || !parsed.symbol || !parsed.action) {
    return {
      orders: [],
      error: parsed.rejection_reason || 'Message Telegram non valide comme signal.',
    };
  }

  const symbol = normalizeTradingSymbol(parsed.symbol);
  const spec = getSymbolSpec(symbol);
  const digits = spec.digits;
  const roundPrice = (v: number) => Number(v.toFixed(digits));

  const quote = marketPrices[symbol];
  const halfSpread = (spec.spreadPips * spec.pipSize) / 2;
  const liveBid = quote?.bid ?? roundPrice(spec.defaultPrice - halfSpread);
  const liveAsk = quote?.ask ?? roundPrice(spec.defaultPrice + halfSpread);
  const chartRef =
    parsed.chart_current_price && parsed.chart_current_price > 0
      ? roundPrice(parsed.chart_current_price)
      : null;
  const marketRef = chartRef ?? (parsed.action === 'BUY' ? liveAsk : liveBid);

  const minDelta = Math.pow(10, -digits) * 0.5;

  const limitTps = (rawList: Array<number | null | undefined>, act: 'BUY' | 'SELL'): number[] => {
    const clean: number[] = [];
    for (const v of rawList) {
      if (v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) > 0) {
        const rounded = roundPrice(Number(v));
        if (!clean.some((existing) => Math.abs(existing - rounded) <= minDelta * 0.5)) {
          clean.push(rounded);
        }
      }
    }
    if (act === 'BUY') clean.sort((a, b) => a - b);
    else clean.sort((a, b) => b - a);
    return effectiveMaxTp > 0 ? clean.slice(0, effectiveMaxTp) : clean.slice(0, 20);
  };

  // Multi-setup branch (e.g. MT5 screenshot with 1 or more independent entry+SL setups)
  if (Array.isArray(parsed.setups) && parsed.setups.length > 0) {
    const validSetups: Array<{
      orderType: OrderType;
      entryPrice: number;
      sl: number | null;
      tps: number[];
      tpLabel: string;
      tpAutoCalculated: boolean;
    }> = [];
    const errors: string[] = [];

    for (let i = 0; i < parsed.setups.length; i++) {
      const s = parsed.setups[i];
      const entryPrice = roundPrice(s.entry_price);
      const refForSetup = chartRef ?? (s.action === 'BUY' ? liveAsk : liveBid);

      let orderType: OrderType;
      if (s.execution_kind === 'MARKET' && Math.abs(entryPrice - refForSetup) <= spec.pipSize * 10) {
        orderType = s.action === 'BUY' ? 'BUY' : 'SELL';
      } else if (s.action === 'BUY') {
        orderType = entryPrice < refForSetup ? 'BUY_LIMIT' : 'BUY_STOP';
      } else {
        orderType = entryPrice > refForSetup ? 'SELL_LIMIT' : 'SELL_STOP';
      }

      const setupSl = s.sl !== null ? roundPrice(s.sl) : null;
      const rawSetupTps =
        Array.isArray(s.tp_targets) && s.tp_targets.length > 0
          ? s.tp_targets
          : [s.tp1, s.tp2, s.tp3];
      const explicitTps = limitTps(rawSetupTps, s.action);

      const zoneTag = s.label?.trim() || `Zone ${i + 1}`;
      let finalTps = [...explicitTps];
      let tpAutoCalculated = false;

      if (finalTps.length === 0 && setupSl !== null) {
        const autoTp = computeAutoTpFromSl({
          action: s.action,
          entryPrice,
          sl: setupSl,
          rrRatio,
          minDelta,
          roundPrice,
        });
        if (autoTp !== null) {
          finalTps = [autoTp];
          tpAutoCalculated = true;
        }
      }

      if (finalTps.length > 1 && tpMode !== 'partial_close') {
        for (let tIdx = 0; tIdx < finalTps.length; tIdx++) {
          const singleTp = finalTps[tIdx];
          const err = validateSignalPrices({
            orderType,
            entryPrice,
            sl: setupSl,
            tp1: singleTp,
            tp2: null,
            tp3: null,
            tpTargets: [singleTp],
          });
          if (err) {
            errors.push(`${zoneTag} TP${tIdx + 1} (${entryPrice.toFixed(digits)}): ${err}`);
          } else {
            validSetups.push({
              orderType,
              entryPrice,
              sl: setupSl,
              tps: [singleTp],
              tpLabel: `${zoneTag} · TP${tIdx + 1}`,
              tpAutoCalculated,
            });
          }
        }
      } else {
        const err = validateSignalPrices({
          orderType,
          entryPrice,
          sl: setupSl,
          tp1: finalTps[0] ?? null,
          tp2: finalTps[1] ?? null,
          tp3: finalTps[2] ?? null,
          tpTargets: finalTps,
        });

        if (err) {
          errors.push(`${zoneTag} (${entryPrice.toFixed(digits)}): ${err}`);
        } else {
          const tpLabel = tpAutoCalculated
            ? `${zoneTag} · TP1 Auto 1:${rrDisplay}`
            : finalTps.length > 1
              ? `${zoneTag} · ${finalTps.map((_, idx) => `TP${idx + 1}`).join('/')}`
              : finalTps.length === 1
                ? `${zoneTag} · TP1`
                : zoneTag;
          validSetups.push({
            orderType,
            entryPrice,
            sl: setupSl,
            tps: finalTps,
            tpLabel,
            tpAutoCalculated,
          });
        }
      }
    }

    if (validSetups.length === 0) {
      return {
        orders: [],
        error: errors[0] || 'Aucun setup détecté sur l’image ne respecte les règles SL/TP.',
      };
    }

    const setupLots =
      tpMode === 'full_lot'
        ? validSetups.map(() => Number(Math.max(0.01, masterLot).toFixed(2)))
        : splitLotAcrossOrders(masterLot, validSetups.length);

    return {
      orders: validSetups.map((vs, idx) => ({
        order_type: vs.orderType,
        entry_price: vs.entryPrice,
        lot: setupLots[idx],
        sl: vs.sl,
        tp1: vs.tps[0] ?? null,
        tp2: vs.tps[1] ?? null,
        tp3: vs.tps[2] ?? null,
        tp_targets: vs.tps,
        zone_role: 'single',
        tp_label: vs.tpLabel,
        tp_auto_calculated: vs.tpAutoCalculated,
      })),
      error: null,
    };
  }

  const sl = parsed.sl !== null ? roundPrice(parsed.sl) : null;
  const rawTpSource =
    Array.isArray(parsed.tp_targets) && parsed.tp_targets.length > 0
      ? parsed.tp_targets
      : [parsed.tp1, parsed.tp2, parsed.tp3];
  const selectedTps = limitTps(rawTpSource, parsed.action);

  const eMin = parsed.entry_min !== null ? roundPrice(parsed.entry_min) : null;
  const eMax = parsed.entry_max !== null ? roundPrice(parsed.entry_max) : null;
  const isZone = eMin !== null && eMax !== null && Math.abs(eMax - eMin) > minDelta;

  if (isZone && eMin !== null && eMax !== null) {
    const zMin = roundPrice(Math.min(eMin, eMax));
    const zMax = roundPrice(Math.max(eMin, eMax));
    const zMid = roundPrice((zMin + zMax) / 2);

    // Determine how many entry points to place inside the zone:
    // - When explicit TPs exist: N entries uniformly distributed across [zMin..zMax] (1 per TP)
    // - When no explicit TP exists (auto TP mode): 3 classic points (min/mid/max), capped if maxTpCount in {1,2}
    const desiredCount =
      selectedTps.length > 0
        ? selectedTps.length
        : effectiveMaxTp > 0 && effectiveMaxTp < 3
          ? effectiveMaxTp
          : 3;

    const rawPoints: Array<{ role: 'min' | 'mid' | 'max' | 'zone'; price: number }> = [];
    if (desiredCount === 1) {
      const distMin = Math.abs(zMin - marketRef);
      const distMax = Math.abs(zMax - marketRef);
      const pickMin =
        Math.abs(distMin - distMax) > minDelta
          ? distMin < distMax
          : parsed.action === 'BUY';
      rawPoints.push({
        role: pickMin ? 'min' : 'max',
        price: pickMin ? zMin : zMax,
      });
    } else if (desiredCount === 2) {
      rawPoints.push({ role: 'min', price: zMin }, { role: 'max', price: zMax });
    } else if (desiredCount === 3) {
      rawPoints.push(
        { role: 'min', price: zMin },
        { role: 'mid', price: zMid },
        { role: 'max', price: zMax }
      );
    } else {
      for (let i = 0; i < desiredCount; i++) {
        const ratio = i / (desiredCount - 1);
        const price = roundPrice(zMin + (zMax - zMin) * ratio);
        const role: 'min' | 'mid' | 'max' | 'zone' =
          i === 0 ? 'min' : i === desiredCount - 1 ? 'max' : 'zone';
        rawPoints.push({ role, price });
      }
    }

    // Sort zone entry levels by proximity to current market price (nearest takes TP1 -> farthest takes TPN)
    const sortedByProximity = [...rawPoints].sort((a, b) => {
      const distDiff = Math.abs(a.price - marketRef) - Math.abs(b.price - marketRef);
      if (Math.abs(distDiff) > minDelta) return distDiff;
      return parsed.action === 'BUY' ? b.price - a.price : a.price - b.price;
    });

    const validCandidates: Array<{
      role: 'min' | 'mid' | 'max' | 'zone';
      price: number;
      orderType: OrderType;
      assignedTp: number | null;
      tpLabel: string;
      tpAutoCalculated: boolean;
    }> = [];
    const errors: string[] = [];

    for (let rank = 0; rank < sortedByProximity.length; rank++) {
      const pt = sortedByProximity[rank];
      const orderType: OrderType =
        parsed.action === 'BUY'
          ? pt.price < marketRef
            ? 'BUY_LIMIT'
            : 'BUY_STOP'
          : pt.price > marketRef
            ? 'SELL_LIMIT'
            : 'SELL_STOP';

      let assignedTp = selectedTps.length > 0 ? selectedTps[Math.min(rank, selectedTps.length - 1)] : null;
      let tpLabel = assignedTp !== null ? `TP${rank + 1}` : '';
      let tpAutoCalculated = false;

      if (assignedTp === null && sl !== null) {
        const autoTp = computeAutoTpFromSl({
          action: parsed.action,
          entryPrice: pt.price,
          sl,
          rrRatio,
          minDelta,
          roundPrice,
        });
        if (autoTp !== null) {
          assignedTp = autoTp;
          tpAutoCalculated = true;
          tpLabel = `TP1 Auto 1:${rrDisplay}`;
        }
      }

      const err = validateSignalPrices({
        orderType,
        entryPrice: pt.price,
        sl,
        tp1: assignedTp,
        tp2: null,
        tp3: null,
        tpTargets: assignedTp !== null ? [assignedTp] : [],
      });
      if (err) {
        errors.push(`${pt.role} (${pt.price.toFixed(digits)}): ${err}`);
      } else {
        validCandidates.push({
          role: pt.role,
          price: pt.price,
          orderType,
          assignedTp,
          tpLabel,
          tpAutoCalculated,
        });
      }
    }

    if (validCandidates.length === 0) {
      return {
        orders: [],
        error: errors[0] || 'Aucun des niveaux de la zone d’entrée ne respecte les règles SL/TP.',
      };
    }

    const zoneLots =
      tpMode === 'full_lot'
        ? validCandidates.map(() => Number(Math.max(0.01, masterLot).toFixed(2)))
        : splitLotAcrossOrders(masterLot, validCandidates.length);

    return {
      orders: validCandidates.map((c, idx) => ({
        order_type: c.orderType,
        entry_price: c.price,
        lot: zoneLots[idx],
        sl,
        tp1: c.assignedTp,
        tp2: null,
        tp3: null,
        tp_targets: c.assignedTp !== null ? [c.assignedTp] : [],
        zone_role: c.role,
        tp_label: c.tpLabel || undefined,
        tp_auto_calculated: c.tpAutoCalculated,
      })),
      error: null,
    };
  }

  // Single entry (MARKET / LIMIT / STOP)
  const singleEntry = eMin ?? eMax ?? roundPrice(marketRef);
  let orderType: OrderType;
  if (parsed.execution_kind === 'MARKET' || (eMin === null && eMax === null)) {
    orderType = parsed.action === 'BUY' ? 'BUY' : 'SELL';
  } else if (parsed.action === 'BUY') {
    orderType = singleEntry < marketRef ? 'BUY_LIMIT' : 'BUY_STOP';
  } else {
    orderType = singleEntry > marketRef ? 'SELL_LIMIT' : 'SELL_STOP';
  }

  let effectiveTps = [...selectedTps];
  let tpAutoCalculated = false;
  if (effectiveTps.length === 0 && sl !== null) {
    const autoTp = computeAutoTpFromSl({
      action: parsed.action,
      entryPrice: singleEntry,
      sl,
      rrRatio,
      minDelta,
      roundPrice,
    });
    if (autoTp !== null) {
      effectiveTps = [autoTp];
      tpAutoCalculated = true;
    }
  }

  if (effectiveTps.length > 1 && tpMode !== 'partial_close') {
    const validPerTp: Array<{ tp: number; label: string }> = [];
    const errors: string[] = [];
    for (let i = 0; i < effectiveTps.length; i++) {
      const tpPrice = effectiveTps[i];
      const err = validateSignalPrices({
        orderType,
        entryPrice: singleEntry,
        sl,
        tp1: tpPrice,
        tp2: null,
        tp3: null,
        tpTargets: [tpPrice],
      });
      if (err) {
        errors.push(`TP${i + 1} (${tpPrice.toFixed(digits)}): ${err}`);
      } else {
        validPerTp.push({ tp: tpPrice, label: `TP${i + 1}` });
      }
    }

    if (validPerTp.length === 0) {
      return { orders: [], error: errors[0] || 'Aucun Take Profit valide par rapport au prix d’entrée.' };
    }

    const lots =
      tpMode === 'full_lot'
        ? validPerTp.map(() => Number(Math.max(0.01, masterLot).toFixed(2)))
        : splitLotAcrossOrders(masterLot, validPerTp.length);

    return {
      orders: validPerTp.map((item, idx) => ({
        order_type: orderType,
        entry_price: singleEntry,
        lot: lots[idx],
        sl,
        tp1: item.tp,
        tp2: null,
        tp3: null,
        tp_targets: [item.tp],
        zone_role: 'single',
        tp_label: item.label,
        tp_auto_calculated: false,
      })),
      error: null,
    };
  }

  const priceErr = validateSignalPrices({
    orderType,
    entryPrice: singleEntry,
    sl,
    tp1: effectiveTps[0] ?? null,
    tp2: effectiveTps[1] ?? null,
    tp3: effectiveTps[2] ?? null,
    tpTargets: effectiveTps,
  });
  if (priceErr) {
    return { orders: [], error: priceErr };
  }

  const singleTpLabel = tpAutoCalculated
    ? `TP1 Auto 1:${rrDisplay}`
    : effectiveTps.length > 1
      ? `Partiel ${effectiveTps.map((_, idx) => `TP${idx + 1}`).join('/')}`
      : effectiveTps.length === 1
        ? 'TP1'
        : undefined;

  return {
    orders: [
      {
        order_type: orderType,
        entry_price: singleEntry,
        lot: Number(Math.max(0.01, masterLot).toFixed(2)),
        sl,
        tp1: effectiveTps[0] ?? null,
        tp2: effectiveTps[1] ?? null,
        tp3: effectiveTps[2] ?? null,
        tp_targets: effectiveTps,
        zone_role: 'single',
        tp_label: singleTpLabel,
        tp_auto_calculated: tpAutoCalculated,
      },
    ],
    error: null,
  };
}

export interface FetchedTelegramMessage {
  externalMessageId: number;
  text: string;
  dateIso: string;
  chatId?: string;
  chatUsername?: string;
  imageUrl?: string;
  telegramFileId?: string;
  mediaKind: TelegramMediaKind;
}

export function isAllowedTelegramMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false;
    return /^([a-z0-9-]+\.)*(telegram-cdn\.org|cdn-telegram\.org|t\.me)$/.test(host);
  } catch {
    return false;
  }
}

async function readResponseBufferWithLimit(resp: globalThis.Response, maxBytes: number): Promise<Buffer> {
  const clHeader = resp.headers.get('content-length');
  if (clHeader && Number(clHeader) > maxBytes) {
    throw new Error('Image Telegram trop volumineuse (> 5 Mo).');
  }
  if (!resp.body) {
    const arrBuf = await resp.arrayBuffer();
    if (arrBuf.byteLength > maxBytes) {
      throw new Error('Image Telegram trop volumineuse (> 5 Mo).');
    }
    return Buffer.from(arrBuf);
  }
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Image Telegram trop volumineuse (> 5 Mo).');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks, total);
}

export async function downloadPublicTelegramImage(
  rawUrl: string
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  let currentUrl = String(rawUrl || '').trim();
  if (!isAllowedTelegramMediaUrl(currentUrl)) {
    throw new Error('URL média Telegram non autorisée.');
  }

  for (let hop = 0; hop < 3; hop++) {
    const resp = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AccountManagerMAM/1.0)',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) throw new Error('Redirection média Telegram invalide.');
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!isAllowedTelegramMediaUrl(nextUrl)) {
        throw new Error('Redirection vers un domaine média non autorisé.');
      }
      currentUrl = nextUrl;
      continue;
    }

    if (!resp.ok) {
      throw new Error(`Impossible de télécharger l’image Telegram (HTTP ${resp.status}).`);
    }

    const buffer = await readResponseBufferWithLimit(resp, MAX_TELEGRAM_IMAGE_BYTES);
    const detected = detectImageBufferType(buffer);
    if (!detected) {
      throw new Error('Le fichier média Telegram n’est pas une image valide (PNG, JPG, WEBP ou GIF).');
    }
    return { buffer, mimeType: detected.mime, ext: detected.ext };
  }

  throw new Error('Trop de redirections lors du téléchargement média Telegram.');
}

export async function downloadTelegramBotFile(
  botToken: string,
  fileId: string
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  const cleanToken = String(botToken || '').trim();
  if (!/^\d{6,15}:[A-Za-z0-9_-]{20,80}$/.test(cleanToken)) {
    throw new Error('Format de jeton Bot Telegram invalide.');
  }
  const cleanFileId = String(fileId || '').trim();
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(cleanFileId)) {
    throw new Error('Identifiant de fichier Telegram invalide.');
  }

  const metaResp = await fetch(
    `https://api.telegram.org/bot${cleanToken}/getFile?file_id=${encodeURIComponent(cleanFileId)}`,
    {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }
  );
  const metaJson = (await metaResp.json()) as {
    ok?: boolean;
    description?: string;
    result?: { file_path?: string; file_size?: number };
  };
  if (!metaResp.ok || !metaJson.ok || !metaJson.result?.file_path) {
    throw new Error(metaJson.description || 'Impossible de localiser le fichier via Telegram Bot API.');
  }
  if (metaJson.result.file_size && metaJson.result.file_size > MAX_TELEGRAM_IMAGE_BYTES) {
    throw new Error('Fichier image Bot Telegram trop volumineux (> 5 Mo).');
  }

  const filePath = String(metaJson.result.file_path).replace(/^\/+/, '');
  if (!filePath || filePath.includes('..') || /^[a-z]+:\/\//i.test(filePath)) {
    throw new Error('Chemin de fichier Bot Telegram invalide.');
  }

  const fileResp = await fetch(`https://api.telegram.org/file/bot${cleanToken}/${filePath}`, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!fileResp.ok) {
    throw new Error(`Téléchargement fichier Bot Telegram impossible (HTTP ${fileResp.status}).`);
  }

  const buffer = await readResponseBufferWithLimit(fileResp, MAX_TELEGRAM_IMAGE_BYTES);
  const detected = detectImageBufferType(buffer);
  if (!detected) {
    throw new Error('La pièce jointe Telegram n’est pas une image supportée (PNG, JPG, WEBP, GIF).');
  }
  return { buffer, mimeType: detected.mime, ext: detected.ext };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&#39;/gi, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function fetchPublicTelegramChannelMessages(
  usernameInput: string,
  minExternalId = 0
): Promise<FetchedTelegramMessage[]> {
  const cleanUser = String(usernameInput || '').replace(/^@+/, '').trim();
  if (!/^[A-Za-z0-9_]{4,64}$/.test(cleanUser)) {
    throw new Error("Nom de canal public Telegram invalide (attendu : @nomcanal alphanumérique).");
  }

  // Strictly fixed origin https://t.me/s/ to avoid arbitrary URL fetches
  const targetUrl = `https://t.me/s/${cleanUser}`;
  const resp = await fetch(targetUrl, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; AccountManagerMAM/1.0)',
      'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    throw new Error(`Impossible de lire le canal public @${cleanUser} (HTTP ${resp.status}).`);
  }

  const html = await resp.text();
  if (
    html.includes('tgme_page_extra') &&
    !html.includes('tgme_widget_message') &&
    html.includes('If you have')
  ) {
    throw new Error(
      `Le canal @${cleanUser} n'a pas d'aperçu public web activé (utilisez un Bot Telegram admin du canal).`
    );
  }

  const results: FetchedTelegramMessage[] = [];
  const blockRegex = /data-post="([^"]+)"([\s\S]*?)(?=<div class="tgme_widget_message_wrap|<\/section>|$)/g;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(html)) !== null) {
    const dataPost = match[1] || '';
    const block = match[2] || '';
    const parts = dataPost.split('/');
    const msgId = Number(parts[parts.length - 1]);
    if (!Number.isFinite(msgId) || msgId <= 0 || msgId <= minExternalId) continue;

    const textMatch = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(
      block
    );
    const cleanText = textMatch ? decodeHtmlEntities(textMatch[1]) : '';

    const photoMatch =
      /class="tgme_widget_message_photo_wrap[^"]*"[^>]*style="[^"]*background-image:\s*url\(['"]?(https:\/\/[^'")\s]+)['"]?\)/i.exec(
        block
      );
    const candidatePhoto = photoMatch?.[1]?.replace(/&amp;/g, '&') || '';
    const imageUrl = candidatePhoto && isAllowedTelegramMediaUrl(candidatePhoto) ? candidatePhoto : undefined;

    if (!cleanText && !imageUrl) continue;

    const mediaKind: TelegramMediaKind =
      imageUrl && cleanText ? 'image+text' : imageUrl ? 'image' : 'text';

    const timeMatch = /<time[^>]*datetime="([^"]+)"/i.exec(block);
    const dateIso = timeMatch?.[1] || new Date().toISOString();

    results.push({
      externalMessageId: msgId,
      text: cleanText,
      dateIso,
      chatUsername: `@${cleanUser.toLowerCase()}`,
      imageUrl,
      mediaKind,
    });
  }

  // Keep ascending order by message ID, max last 15 messages per sync cycle
  results.sort((a, b) => a.externalMessageId - b.externalMessageId);
  return results.slice(-15);
}

export interface BotUpdatesBatch {
  nextOffset: number;
  messages: FetchedTelegramMessage[];
}

export function extractBotPostMediaFileId(post: Record<string, unknown>): string | undefined {
  if (Array.isArray(post.photo) && post.photo.length > 0) {
    const photos = (post.photo as Array<{ file_id?: string; file_size?: number; width?: number }>).filter(
      (p) => typeof p?.file_id === 'string' && p.file_id.trim().length > 0
    );
    const sorted = [...photos].sort(
      (a, b) => (Number(b.file_size || b.width || 0)) - (Number(a.file_size || a.width || 0))
    );
    const withinCap = sorted.find((p) => !p.file_size || p.file_size <= MAX_TELEGRAM_IMAGE_BYTES);
    return (withinCap || sorted[sorted.length - 1])?.file_id;
  }

  const doc = post.document as { file_id?: string; mime_type?: string; file_size?: number } | undefined;
  if (
    doc &&
    typeof doc.file_id === 'string' &&
    doc.mime_type?.toLowerCase().startsWith('image/') &&
    (!doc.file_size || doc.file_size <= MAX_TELEGRAM_IMAGE_BYTES)
  ) {
    return doc.file_id;
  }

  return undefined;
}

export async function fetchTelegramBotUpdates(
  botToken: string,
  offset: number
): Promise<BotUpdatesBatch> {
  const cleanToken = String(botToken || '').trim();
  if (!/^\d{6,15}:[A-Za-z0-9_-]{20,80}$/.test(cleanToken)) {
    throw new Error('Format de jeton Bot Telegram invalide.');
  }

  const params = new URLSearchParams({
    offset: String(Math.max(0, Math.floor(offset))),
    limit: '50',
    timeout: '0',
    allowed_updates: JSON.stringify(['channel_post', 'edited_channel_post', 'message']),
  });

  const resp = await fetch(`https://api.telegram.org/bot${cleanToken}/getUpdates?${params.toString()}`, {
    method: 'GET',
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await resp.json()) as {
    ok?: boolean;
    description?: string;
    result?: Array<{
      update_id?: number;
      channel_post?: Record<string, unknown>;
      edited_channel_post?: Record<string, unknown>;
      message?: Record<string, unknown>;
    }>;
  };

  if (!resp.ok || !data.ok) {
    throw new Error(data.description || `Erreur Telegram Bot API (HTTP ${resp.status}).`);
  }

  let maxUpdateId = offset - 1;
  const messages: FetchedTelegramMessage[] = [];

  for (const upd of data.result || []) {
    if (typeof upd.update_id === 'number' && upd.update_id > maxUpdateId) {
      maxUpdateId = upd.update_id;
    }
    const post = upd.channel_post || upd.edited_channel_post || upd.message;
    if (!post) continue;

    const text = String(post.text || post.caption || '').trim();
    const telegramFileId = extractBotPostMediaFileId(post);
    if (!text && !telegramFileId) continue;

    const mediaKind: TelegramMediaKind =
      telegramFileId && text ? 'image+text' : telegramFileId ? 'image' : 'text';

    const msgId = Number(post.message_id || 0);
    const chat = (post.chat || {}) as { id?: number | string; username?: string };
    const chatId = chat.id !== undefined ? String(chat.id) : undefined;
    const chatUsername = chat.username ? `@${String(chat.username).toLowerCase()}` : undefined;
    const unixDate = Number(post.date || 0);
    const dateIso = unixDate > 0 ? new Date(unixDate * 1000).toISOString() : new Date().toISOString();

    messages.push({
      externalMessageId: msgId,
      text,
      dateIso,
      chatId,
      chatUsername,
      telegramFileId,
      mediaKind,
    });
  }

  return {
    nextOffset: maxUpdateId + 1,
    messages,
  };
}

export async function testTelegramBotToken(botToken: string): Promise<{
  id: number;
  username: string;
  firstName: string;
}> {
  const cleanToken = String(botToken || '').trim();
  if (!/^\d{6,15}:[A-Za-z0-9_-]{20,80}$/.test(cleanToken)) {
    throw new Error('Format de jeton Bot Telegram invalide (attendu : 123456789:ABC...).');
  }
  const resp = await fetch(`https://api.telegram.org/bot${cleanToken}/getMe`, {
    method: 'GET',
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    description?: string;
    result?: { id?: number; username?: string; first_name?: string };
  };
  if (!resp.ok || !data.ok || !data.result) {
    throw new Error(data.description || `Jeton Bot Telegram refusé (HTTP ${resp.status}).`);
  }
  return {
    id: Number(data.result.id || 0),
    username: data.result.username ? `@${String(data.result.username)}` : '',
    firstName: String(data.result.first_name || 'Bot Telegram'),
  };
}

export async function parseTelegramSignalWithByok(params: {
  rawText: string;
  provider: TelegramByokProvider;
  apiKey: string;
  model?: string;
  baseUrl?: string;
}): Promise<TelegramParsedSignal> {
  const cleanText = String(params.rawText || '').trim();
  if (!cleanText || cleanText.length < 6) {
    return buildEmptyInvalidSignal('Message trop court pour contenir un signal de trading.');
  }
  const chosenModel = params.model?.trim() || DEFAULT_BYOK_MODELS[params.provider];
  if (params.provider === 'gemini') {
    return parseTelegramSignalWithGemini(cleanText, {
      apiKey: params.apiKey,
      model: chosenModel,
    });
  }

  const rawJson = await callOpenAiCompatibleChat({
    provider: params.provider,
    apiKey: params.apiKey,
    model: chosenModel,
    baseUrl: params.baseUrl,
    requireJson: true,
    messages: [
      { role: 'system', content: OPENAI_TEXT_JSON_INSTRUCTION },
      { role: 'user', content: `Analyse ce message Telegram :\n\n${cleanText.slice(0, 4000)}` },
    ],
  });

  const parsedObj = extractJsonObjectFromResponse(rawJson);
  return normalizeTextParsedSignal(
    parsedObj,
    `Analysé via BYOK ${params.provider.toUpperCase()} (${chosenModel})`,
    cleanText
  );
}

export async function parseTelegramImageSignalWithByok(params: {
  imageBase64: string;
  mimeType: string;
  captionText?: string;
  provider: TelegramByokProvider;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fewShotExamples?: TelegramVisionFewShotExample[];
}): Promise<TelegramParsedSignal> {
  const cleanB64 = String(params.imageBase64 || '').replace(/\s+/g, '');
  const cleanMime = String(params.mimeType || 'image/jpeg').trim();
  const caption = String(params.captionText || '').trim();
  const fewShot = (params.fewShotExamples || []).slice(0, 3);

  if (!cleanB64) {
    return buildEmptyInvalidSignal('Image manquante ou vide.');
  }
  const chosenModel = params.model?.trim() || DEFAULT_BYOK_MODELS[params.provider];
  if (params.provider === 'gemini') {
    return parseTelegramImageSignalWithGemini({
      imageBase64: cleanB64,
      mimeType: cleanMime,
      captionText: caption,
      apiKey: params.apiKey,
      model: chosenModel,
      fewShotExamples: fewShot,
    });
  }

  const promptText = caption
    ? `Analyse cette NOUVELLE image de signal Telegram (graphique MT5/TradingView OU carte texte de trading) et combine-la avec sa légende associée :\n\nLégende Telegram : ${caption.slice(0, 1500)}`
    : `Analyse cette NOUVELLE image de signal Telegram (graphique MT5/TradingView OU carte texte de trading) et extrais le(s) setup(s) complet(s) (symbole, direction, entrée/zone ou marché, SL et tous les TP).`;

  const targetUserMsg = {
    role: 'user',
    content: [
      { type: 'text', text: promptText },
      {
        type: 'image_url',
        image_url: { url: `data:${cleanMime};base64,${cleanB64}` },
      },
    ],
  };

  let rawJson = '';
  if (fewShot.length > 0) {
    const fewShotMessages: Array<Record<string, unknown>> = [
      {
        role: 'system',
        content: `${OPENAI_VISION_JSON_INSTRUCTION}${buildVisualRulesPreamble(fewShot, false)}`,
      },
      ...fewShot.flatMap((ex, idx) => [
        {
          role: 'user',
          content: [
            { type: 'text', text: buildFewShotExampleUserPrompt(ex, idx) },
            {
              type: 'image_url',
              image_url: { url: `data:${ex.mimeType};base64,${ex.imageBase64}` },
            },
          ],
        },
        {
          role: 'assistant',
          content: buildExpectedVisionJsonForFewShot(ex),
        },
      ]),
      targetUserMsg,
    ];

    try {
      rawJson = await callOpenAiCompatibleChat({
        provider: params.provider,
        apiKey: params.apiKey,
        model: chosenModel,
        baseUrl: params.baseUrl,
        requireJson: true,
        timeoutMs: 40_000,
        messages: fewShotMessages,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Do not fall back on auth or quota errors; otherwise fall back cleanly to single-image + textual visual rules
      if (/refusée|invalide|Quota|limite/i.test(msg)) {
        throw err;
      }
      rawJson = await callOpenAiCompatibleChat({
        provider: params.provider,
        apiKey: params.apiKey,
        model: chosenModel,
        baseUrl: params.baseUrl,
        requireJson: true,
        timeoutMs: 35_000,
        messages: [
          {
            role: 'system',
            content: `${OPENAI_VISION_JSON_INSTRUCTION}${buildVisualRulesPreamble(fewShot, true)}`,
          },
          targetUserMsg,
        ],
      });
    }
  } else {
    rawJson = await callOpenAiCompatibleChat({
      provider: params.provider,
      apiKey: params.apiKey,
      model: chosenModel,
      baseUrl: params.baseUrl,
      requireJson: true,
      timeoutMs: 35_000,
      messages: [
        { role: 'system', content: OPENAI_VISION_JSON_INSTRUCTION },
        targetUserMsg,
      ],
    });
  }

  const rawObj = extractJsonObjectFromResponse(rawJson);
  const normalized = normalizeVisionParsedSignal(rawObj);
  if (fewShot.length > 0) {
    normalized.visual_example_ids = fewShot.map((e) => e.id);
  }
  return normalized;
}

export async function testGeminiConnection(options?: {
  apiKey?: string;
  model?: string;
}): Promise<{ model: string; reply: string }> {
  const ai = getGeminiClient(options?.apiKey);
  const modelName = options?.model?.trim() || 'gemini-4-hydrogen';
  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: 'Réponds uniquement par le mot OK.',
      config:
        modelName.includes('gemini-4') || modelName.includes('gemini-3') || modelName.includes('gemini-2.5')
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : undefined,
    });
    const reply = (response.text ?? '').trim();
    if (!reply) {
      throw new Error('Réponse vide reçue de Gemini AI.');
    }
    return {
      model: modelName,
      reply: reply.slice(0, 60),
    };
  } catch (err) {
    throw normalizeGeminiError(err);
  }
}

export async function testByokConnection(params: {
  provider: TelegramByokProvider;
  apiKey: string;
  model?: string;
  baseUrl?: string;
}): Promise<{ provider: TelegramByokProvider; model: string; reply: string }> {
  const chosenModel = params.model?.trim() || DEFAULT_BYOK_MODELS[params.provider];
  if (params.provider === 'gemini') {
    const res = await testGeminiConnection({ apiKey: params.apiKey, model: chosenModel });
    return { provider: 'gemini', model: res.model, reply: res.reply };
  }
  const reply = await callOpenAiCompatibleChat({
    provider: params.provider,
    apiKey: params.apiKey,
    model: chosenModel,
    baseUrl: params.baseUrl,
    requireJson: false,
    timeoutMs: 15_000,
    messages: [{ role: 'user', content: 'Réponds uniquement par le mot OK.' }],
  });
  if (!reply) {
    throw new Error(`Réponse vide reçue du fournisseur BYOK (${params.provider}).`);
  }
  return {
    provider: params.provider,
    model: chosenModel,
    reply: reply.slice(0, 60),
  };
}

export function hashTelegramContent(rawText: string, imageSha256 = ''): string {
  return crypto
    .createHash('sha256')
    .update(`${rawText.trim()}::${imageSha256}`)
    .digest('hex')
    .slice(0, 24);
}
