export type IpdaZone = number | [number, number];

export interface IpdaTechnicalFields {
  tf?: string;
  bsl?: number[];
  ssl?: number[];
  fvg?: IpdaZone[];
  ob?: IpdaZone[];
  ote?: IpdaZone;
}

export interface IpdaCompactValid extends IpdaTechnicalFields {
  is_valid_ipda_signal: true;
  sym?: string;
  dir?: 'BUY' | 'SELL';
  entry?: IpdaZone;
  sl?: number;
  tp?: number[];
}

export interface IpdaCompactInvalid {
  is_valid_ipda_signal: false;
}

export type IpdaCompactResult = IpdaCompactValid | IpdaCompactInvalid;

export interface BuildCompactIpdaInput {
  rawText?: string;
  isValidSignal?: boolean;
  symbol?: string | null;
  action?: string | null;
  entryMin?: number | null;
  entryMax?: number | null;
  sl?: number | null;
  tpTargets?: Array<number | null | undefined> | null;
  ipda?: Partial<IpdaTechnicalFields> | null;
}

const PROMO_NOISE_RE =
  /(?:https?:\/\/|t\.me\/|www\.|telegram|vip\s+(?:group|channel|access|member|signal\s*#?\d*)|join\s+(?:now|vip|us|our|free)|dm\s+@|contact\s+@|subscribe|abonnez|rejoignez|promo|discount|bonus|giveaway|good\s+morning|good\s+evening|bonjour|bonsoir|salut|hello|guys|team|famille|let'?s\s+go|boom+|congrats?|bravo|felicitations|félicitations|patience|discipline|mindset|manage\s+(?:your\s+)?risk|risk\s+management|not\s+financial\s+advice|nfa|dyor|disclaimer|lot\s*size|use\s+proper\s+lot|capital|bilan|recap|résultat|resultat)/i;

const TECH_KEEP_RE =
  /\b(?:BUY|SELL|LONG|SHORT|ACHAT|VENTE|LIMIT|STOP|MARKET|NOW|ENTRY|ENTR[ÉE]E|ZONE|SL|STOP\s*LOSS|STOPLOSS|INVALIDATION|TP\d*|TAKE\s*PROFIT|TARGET|OBJECTIF|BSL|SSL|EQH|EQL|PDH|PDL|FVG|IFVG|IMBALANCE|OB|ORDER\s*BLOCK|BREAKER|MITIGATION|OTE|M(?:1|5|15|30)|H(?:1|4)|D1|W1|MN|1m|5m|15m|30m|1h|4h|1d|1w|XAUUSD|GOLD|XAGUSD|EURUSD|GBPUSD|USDJPY|USDCAD|AUDUSD|NZDUSD|USDCHF|GBPJPY|EURJPY|NAS100|US100|US30|SPX500|US500|GER40|DAX|BTCUSD|ETHUSD|Volatility|Boom|Crash|Step)\b/i;

function roundClean(num: number): number {
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(6).replace(/\.?0+$/, ''));
}

function parsePriceNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  // Handle European decimal comma when no dot is present
  const normalized =
    cleaned.includes(',') && !cleaned.includes('.')
      ? cleaned.replace(',', '.')
      : cleaned.replace(/,/g, '');
  const n = Number(normalized);
  if (!Number.isFinite(n) || n <= 0) return null;
  return roundClean(n);
}

export function normalizeIpdaTimeframe(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return undefined;
  const map: Record<string, string> = {
    '1M': 'M1',
    M1: 'M1',
    '1MIN': 'M1',
    '5M': 'M5',
    M5: 'M5',
    '5MIN': 'M5',
    '15M': 'M15',
    M15: 'M15',
    '15MIN': 'M15',
    '30M': 'M30',
    M30: 'M30',
    '30MIN': 'M30',
    '1H': 'H1',
    H1: 'H1',
    '60M': 'H1',
    '4H': 'H4',
    H4: 'H4',
    '240M': 'H4',
    '1D': 'D1',
    D1: 'D1',
    DAILY: 'D1',
    '1W': 'W1',
    W1: 'W1',
    WEEKLY: 'W1',
    MN: 'MN',
    MN1: 'MN',
    '1MO': 'MN',
    MONTHLY: 'MN',
  };
  return map[s];
}

function extractNumbersList(segment: string): number[] {
  const matches = segment.match(/\d+(?:[.,]\d+)?/g) || [];
  const out: number[] = [];
  for (const m of matches) {
    const n = parsePriceNumber(m);
    if (n !== null && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 6);
}

function extractZonesFromSegment(segment: string): IpdaZone[] {
  const zones: IpdaZone[] = [];
  const rangeRe = /(\d+(?:[.,]\d+)?)\s*(?:-|–|—|\/|\bto\b|\bà\b)\s*(\d+(?:[.,]\d+)?)/gi;
  let consumed = segment;
  let match: RegExpExecArray | null;
  while ((match = rangeRe.exec(segment)) !== null) {
    const a = parsePriceNumber(match[1]);
    const b = parsePriceNumber(match[2]);
    if (a !== null && b !== null) {
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      zones.push(low === high ? low : [low, high]);
      consumed = consumed.replace(match[0], ' ');
    }
  }
  for (const n of extractNumbersList(consumed)) {
    zones.push(n);
  }
  return zones.slice(0, 4);
}

function sanitizeNumberArray(arr: unknown, maxLen = 6): number[] | undefined {
  if (!Array.isArray(arr)) return undefined;
  const out: number[] = [];
  for (const item of arr) {
    const n = Number(item);
    if (Number.isFinite(n) && n > 0) {
      const r = roundClean(n);
      if (!out.includes(r)) out.push(r);
    }
  }
  return out.length > 0 ? out.slice(0, maxLen) : undefined;
}

function sanitizeZoneArray(arr: unknown, maxLen = 4): IpdaZone[] | undefined {
  if (!Array.isArray(arr)) return undefined;
  const out: IpdaZone[] = [];
  for (const item of arr) {
    if (Array.isArray(item) && item.length >= 2) {
      const a = Number(item[0]);
      const b = Number(item[1]);
      if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
        const low = roundClean(Math.min(a, b));
        const high = roundClean(Math.max(a, b));
        out.push(low === high ? low : [low, high]);
      }
    } else {
      const n = Number(item);
      if (Number.isFinite(n) && n > 0) out.push(roundClean(n));
    }
  }
  return out.length > 0 ? out.slice(0, maxLen) : undefined;
}

function sanitizeSingleZone(val: unknown): IpdaZone | undefined {
  if (val === null || val === undefined) return undefined;
  if (Array.isArray(val) && val.length >= 2) {
    const a = Number(val[0]);
    const b = Number(val[1]);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
      const low = roundClean(Math.min(a, b));
      const high = roundClean(Math.max(a, b));
      return low === high ? low : [low, high];
    }
    return undefined;
  }
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? roundClean(n) : undefined;
}

/**
 * Removes emojis, links, @handles, #hashtags, promotional/emotional sentences
 * while preserving concise technical trading & IPDA/ICT lines.
 */
export function stripTelegramNoiseText(rawText: string): string {
  const input = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/t\.me\/\S+/gi, ' ')
    .replace(/@[a-zA-Z0-9_]{3,}/g, ' ')
    .replace(/#[a-zA-Z0-9_]+/g, ' ')
    // Strip common emoji & decorative symbol ranges
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu, ' ');

  const kept: string[] = [];
  for (const rawLine of input.split('\n')) {
    const line = rawLine.replace(/[|•▪▸►◆◇●○★☆✓✔✖✗]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
    if (!line) continue;
    const isPromo = PROMO_NOISE_RE.test(line);
    const hasTech = TECH_KEEP_RE.test(line);
    const isNumericOnly = /^\d+(?:[.,]\d+)?(?:\s*(?:-|–|—|\/)\s*\d+(?:[.,]\d+)?)*$/.test(line);
    if (isPromo && !hasTech) continue;
    if (!hasTech && !isNumericOnly) continue;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

/**
 * Fast, deterministic IPDA/ICT extractor (zero external dependencies, Worker-safe).
 */
export function extractIpdaMetadataFromText(rawText: string): IpdaTechnicalFields {
  const clean = stripTelegramNoiseText(rawText);
  if (!clean) return {};

  const out: IpdaTechnicalFields = {};

  // Timeframe (prefer standalone token or TF:/HTF:/LTF: label)
  const tfLabeled = clean.match(/\b(?:TF|HTF|LTF|TIMEFRAME|UT|UNIT[ÉE]\s+DE\s+TEMPS)\s*[:=\-]?\s*(M(?:1|5|15|30)|H(?:1|4)|D1|W1|MN1?|1m|5m|15m|30m|1h|4h|1d|1w|daily|weekly)\b/i);
  const tfStandalone = clean.match(/(?:^|[\s(\[/,])(M(?:1|5|15|30)|H(?:1|4)|D1|W1|MN|15m|30m|5m|1m|4h|1h|1d|1w)(?:$|[\s)\]/,.:])/i);
  const tf = normalizeIpdaTimeframe(tfLabeled?.[1] || tfStandalone?.[1]);
  if (tf) out.tf = tf;

  const bslSet: number[] = [];
  const sslSet: number[] = [];
  const fvgSet: IpdaZone[] = [];
  const obSet: IpdaZone[] = [];
  let oteZone: IpdaZone | undefined;

  const pushUniqueNum = (target: number[], n: number) => {
    if (target.length < 6 && !target.includes(n)) target.push(n);
  };
  const pushUniqueZone = (target: IpdaZone[], z: IpdaZone) => {
    const key = Array.isArray(z) ? `${z[0]}-${z[1]}` : String(z);
    const exists = target.some((item) => (Array.isArray(item) ? `${item[0]}-${item[1]}` : String(item)) === key);
    if (!exists && target.length < 4) target.push(z);
  };

  for (const line of clean.split('\n')) {
    const bslMatch = line.match(/\b(?:BSL|BUY[\s-]*SIDE\s+LIQUIDITY|EQH|PDH)\b\s*[:=@\-]?\s*([0-9.,\s/\-–—]+)/i);
    if (bslMatch) {
      for (const n of extractNumbersList(bslMatch[1])) pushUniqueNum(bslSet, n);
    }

    const sslMatch = line.match(/\b(?:SSL|SELL[\s-]*SIDE\s+LIQUIDITY|EQL|PDL)\b\s*[:=@\-]?\s*([0-9.,\s/\-–—]+)/i);
    if (sslMatch) {
      for (const n of extractNumbersList(sslMatch[1])) pushUniqueNum(sslSet, n);
    }

    const fvgMatch = line.match(/\b(?:I?FVG|FAIR\s+VALUE\s+GAP|IMBALANCE|IMB)\b\s*[:=@\-]?\s*([0-9.,\s/\-–—toà]+)/i);
    if (fvgMatch) {
      for (const z of extractZonesFromSegment(fvgMatch[1])) pushUniqueZone(fvgSet, z);
    }

    const obMatch = line.match(/\b(?:OB|ORDER\s*BLOCK|BREAKER(?:\s*BLOCK)?|MITIGATION(?:\s*BLOCK)?)\b\s*[:=@\-]?\s*([0-9.,\s/\-–—toà]+)/i);
    if (obMatch) {
      for (const z of extractZonesFromSegment(obMatch[1])) pushUniqueZone(obSet, z);
    }

    if (!oteZone) {
      const oteMatch = line.match(/\b(?:OTE|OPTIMAL\s+TRADE\s+ENTRY)\b\s*[:=@\-]?\s*([0-9.,\s/\-–—toà]+)/i);
      if (oteMatch) {
        const zones = extractZonesFromSegment(oteMatch[1]);
        if (zones.length > 0) oteZone = zones[0];
      }
    }
  }

  if (bslSet.length > 0) out.bsl = bslSet;
  if (sslSet.length > 0) out.ssl = sslSet;
  if (fvgSet.length > 0) out.fvg = fvgSet;
  if (obSet.length > 0) out.ob = obSet;
  if (oteZone !== undefined) out.ote = oteZone;

  return out;
}

export function hasIpdaTechnicalData(data: Partial<IpdaTechnicalFields> | null | undefined): boolean {
  if (!data) return false;
  return Boolean(
    data.tf ||
      (Array.isArray(data.bsl) && data.bsl.length > 0) ||
      (Array.isArray(data.ssl) && data.ssl.length > 0) ||
      (Array.isArray(data.fvg) && data.fvg.length > 0) ||
      (Array.isArray(data.ob) && data.ob.length > 0) ||
      data.ote !== undefined
  );
}

/**
 * Merges deterministic IPDA/ICT extraction, optional AI IPDA metadata and classic trading fields
 * into a minimal, standardized JSON payload.
 */
export function buildCompactIpdaPayload(input: BuildCompactIpdaInput): IpdaCompactResult {
  const fromText = input.rawText ? extractIpdaMetadataFromText(input.rawText) : {};
  const fromAi = input.ipda || {};

  const tf = normalizeIpdaTimeframe(fromAi.tf) || fromText.tf;
  const bsl = sanitizeNumberArray(fromAi.bsl) || fromText.bsl;
  const ssl = sanitizeNumberArray(fromAi.ssl) || fromText.ssl;
  const fvg = sanitizeZoneArray(fromAi.fvg) || fromText.fvg;
  const ob = sanitizeZoneArray(fromAi.ob) || fromText.ob;
  const ote = sanitizeSingleZone(fromAi.ote) ?? fromText.ote;

  const sym = typeof input.symbol === 'string' && input.symbol.trim()
    ? input.symbol.trim().toUpperCase().slice(0, 24)
    : undefined;
  const rawDir = typeof input.action === 'string' ? input.action.trim().toUpperCase() : '';
  const dir: 'BUY' | 'SELL' | undefined = rawDir === 'BUY' || rawDir === 'SELL' ? rawDir : undefined;

  let entry: IpdaZone | undefined;
  const eMin = input.entryMin !== null && input.entryMin !== undefined ? Number(input.entryMin) : NaN;
  const eMax = input.entryMax !== null && input.entryMax !== undefined ? Number(input.entryMax) : NaN;
  if (Number.isFinite(eMin) && eMin > 0 && Number.isFinite(eMax) && eMax > 0) {
    const low = roundClean(Math.min(eMin, eMax));
    const high = roundClean(Math.max(eMin, eMax));
    entry = low === high ? low : [low, high];
  } else if (Number.isFinite(eMin) && eMin > 0) {
    entry = roundClean(eMin);
  } else if (Number.isFinite(eMax) && eMax > 0) {
    entry = roundClean(eMax);
  }

  const slNum = input.sl !== null && input.sl !== undefined ? Number(input.sl) : NaN;
  const sl = Number.isFinite(slNum) && slNum > 0 ? roundClean(slNum) : undefined;

  const tpList: number[] = [];
  if (Array.isArray(input.tpTargets)) {
    for (const t of input.tpTargets) {
      const n = Number(t);
      if (Number.isFinite(n) && n > 0) {
        const r = roundClean(n);
        if (!tpList.includes(r)) tpList.push(r);
      }
    }
  }
  const tp = tpList.length > 0 ? tpList.slice(0, 10) : undefined;

  const hasClassicSignal = Boolean(
    input.isValidSignal || (sym && dir && (sl !== undefined || tp !== undefined || entry !== undefined))
  );
  const hasIpda = Boolean(tf || bsl || ssl || fvg || ob || ote !== undefined);

  // Neither valid classic signal nor actionable IPDA levels -> strict invalid JSON
  if (!hasClassicSignal && !(hasIpda && (sym || dir || bsl || ssl || fvg || ob || ote !== undefined))) {
    return { is_valid_ipda_signal: false };
  }

  const compact: IpdaCompactValid = { is_valid_ipda_signal: true };
  if (sym) compact.sym = sym;
  if (tf) compact.tf = tf;
  if (dir) compact.dir = dir;
  if (bsl && bsl.length > 0) compact.bsl = bsl;
  if (ssl && ssl.length > 0) compact.ssl = ssl;
  if (fvg && fvg.length > 0) compact.fvg = fvg;
  if (ob && ob.length > 0) compact.ob = ob;
  if (ote !== undefined) compact.ote = ote;
  if (entry !== undefined) compact.entry = entry;
  if (sl !== undefined) compact.sl = sl;
  if (tp && tp.length > 0) compact.tp = tp;

  return compact;
}

export function formatCompactIpdaJson(payload: IpdaCompactResult): string {
  return JSON.stringify(payload);
}

function zoneToSkeleton(z: IpdaZone): string {
  return Array.isArray(z) ? '{NUM}-{NUM}' : '{NUM}';
}

/**
 * Generates a short, canonical structural template preview for fast matching and UI display.
 */
export function buildCompactIpdaTemplatePreview(payload: IpdaCompactResult): string {
  if (!payload.is_valid_ipda_signal) return '{"is_valid_ipda_signal":false}';
  const parts: string[] = [];
  if (payload.sym) parts.push('SYM:{SYM}');
  if (payload.tf) parts.push(`TF:${payload.tf}`);
  if (payload.dir) parts.push(`DIR:${payload.dir}`);
  if (payload.bsl?.length) parts.push(`BSL:${payload.bsl.map(() => '{NUM}').join(',')}`);
  if (payload.ssl?.length) parts.push(`SSL:${payload.ssl.map(() => '{NUM}').join(',')}`);
  if (payload.fvg?.length) parts.push(`FVG:${payload.fvg.map(zoneToSkeleton).join(',')}`);
  if (payload.ob?.length) parts.push(`OB:${payload.ob.map(zoneToSkeleton).join(',')}`);
  if (payload.ote !== undefined) parts.push(`OTE:${zoneToSkeleton(payload.ote)}`);
  if (payload.entry !== undefined) parts.push(`ENTRY:${zoneToSkeleton(payload.entry)}`);
  if (payload.sl !== undefined) parts.push('SL:{NUM}');
  if (payload.tp?.length) parts.push(`TP:${payload.tp.map((_, idx) => `{TP${idx + 1}}`).join(',')}`);
  return parts.join('|') || '{"is_valid_ipda_signal":false}';
}

/**
 * Safely decodes a compact IPDA JSON string stored in sample_raw or parsed_json.
 * Returns null for legacy non-JSON raw text.
 */
export function parseCompactIpdaFromJsonString(raw: string | null | undefined): IpdaCompactResult | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (obj.is_valid_ipda_signal === false) {
      return { is_valid_ipda_signal: false };
    }
    if (obj.is_valid_ipda_signal === true) {
      return buildCompactIpdaPayload({
        isValidSignal: true,
        symbol: typeof obj.sym === 'string' ? obj.sym : undefined,
        action: typeof obj.dir === 'string' ? obj.dir : undefined,
        entryMin: Array.isArray(obj.entry) ? Number(obj.entry[0]) : obj.entry !== undefined ? Number(obj.entry) : null,
        entryMax: Array.isArray(obj.entry) ? Number(obj.entry[1]) : obj.entry !== undefined ? Number(obj.entry) : null,
        sl: obj.sl !== undefined ? Number(obj.sl) : null,
        tpTargets: Array.isArray(obj.tp) ? (obj.tp as number[]) : undefined,
        ipda: {
          tf: typeof obj.tf === 'string' ? obj.tf : undefined,
          bsl: Array.isArray(obj.bsl) ? (obj.bsl as number[]) : undefined,
          ssl: Array.isArray(obj.ssl) ? (obj.ssl as number[]) : undefined,
          fvg: Array.isArray(obj.fvg) ? (obj.fvg as IpdaZone[]) : undefined,
          ob: Array.isArray(obj.ob) ? (obj.ob as IpdaZone[]) : undefined,
          ote: obj.ote as IpdaZone | undefined,
        },
      });
    }
    return null;
  } catch {
    return null;
  }
}
