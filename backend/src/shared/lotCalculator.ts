export type OrderType =
  | 'BUY'
  | 'SELL'
  | 'BUY_LIMIT'
  | 'SELL_LIMIT'
  | 'BUY_STOP'
  | 'SELL_STOP';

export type LotMode = 'fixed' | 'multiplier' | 'risk_percent' | 'proportional';
export type RiskBasis = 'balance' | 'equity';
export type UserRole = 'super_admin' | 'master_trader' | 'operator' | 'viewer';
export type TpMode = 'split_lot' | 'full_lot' | 'partial_close';

export interface SymbolSpec {
  symbol: string;
  digits: number;
  pipSize: number;
  pipValuePerLot: number; // USD value per 1 pip movement for 1.00 lot
  defaultPrice: number;
  spreadPips: number;
  category: 'Forex' | 'Métaux' | 'Indices' | 'Crypto';
}

export const SYMBOL_SPECS: Record<string, SymbolSpec> = {
  EURUSD: { symbol: 'EURUSD', digits: 5, pipSize: 0.0001, pipValuePerLot: 10, defaultPrice: 1.08450, spreadPips: 0.8, category: 'Forex' },
  GBPUSD: { symbol: 'GBPUSD', digits: 5, pipSize: 0.0001, pipValuePerLot: 10, defaultPrice: 1.26720, spreadPips: 1.1, category: 'Forex' },
  USDJPY: { symbol: 'USDJPY', digits: 3, pipSize: 0.01, pipValuePerLot: 6.65, defaultPrice: 151.420, spreadPips: 1.0, category: 'Forex' },
  USDCHF: { symbol: 'USDCHF', digits: 5, pipSize: 0.0001, pipValuePerLot: 11.2, defaultPrice: 0.88410, spreadPips: 1.2, category: 'Forex' },
  AUDUSD: { symbol: 'AUDUSD', digits: 5, pipSize: 0.0001, pipValuePerLot: 10, defaultPrice: 0.65480, spreadPips: 1.0, category: 'Forex' },
  XAUUSD: { symbol: 'XAUUSD', digits: 2, pipSize: 0.1, pipValuePerLot: 10, defaultPrice: 2648.50, spreadPips: 2.2, category: 'Métaux' },
  US30: { symbol: 'US30', digits: 1, pipSize: 1.0, pipValuePerLot: 1, defaultPrice: 43250.0, spreadPips: 2.5, category: 'Indices' },
  NAS100: { symbol: 'NAS100', digits: 1, pipSize: 1.0, pipValuePerLot: 1, defaultPrice: 20480.0, spreadPips: 1.8, category: 'Indices' },
  GER40: { symbol: 'GER40', digits: 1, pipSize: 1.0, pipValuePerLot: 1.08, defaultPrice: 19340.0, spreadPips: 1.5, category: 'Indices' },
  BTCUSD: { symbol: 'BTCUSD', digits: 2, pipSize: 1.0, pipValuePerLot: 1, defaultPrice: 91450.00, spreadPips: 15.0, category: 'Crypto' },
  // Indices Synthétiques Deriv (Noms exacts MT5)
  'Volatility 10 Index': { symbol: 'Volatility 10 Index', digits: 3, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 6500.000, spreadPips: 1.5, category: 'Indices' },
  'Volatility 25 Index': { symbol: 'Volatility 25 Index', digits: 3, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 2800.000, spreadPips: 1.5, category: 'Indices' },
  'Volatility 50 Index': { symbol: 'Volatility 50 Index', digits: 4, pipSize: 0.001, pipValuePerLot: 0.1, defaultPrice: 220.0000, spreadPips: 1.5, category: 'Indices' },
  'Volatility 75 Index': { symbol: 'Volatility 75 Index', digits: 2, pipSize: 1.0, pipValuePerLot: 1.0, defaultPrice: 185000.00, spreadPips: 2.0, category: 'Indices' },
  'Volatility 100 Index': { symbol: 'Volatility 100 Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 1450.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 150 Index': { symbol: 'Volatility 150 Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 1200.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 200 Index': { symbol: 'Volatility 200 Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 950.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 250 Index': { symbol: 'Volatility 250 Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 750.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 10 (1s) Index': { symbol: 'Volatility 10 (1s) Index', digits: 2, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 9200.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 25 (1s) Index': { symbol: 'Volatility 25 (1s) Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 380000.00, spreadPips: 2.0, category: 'Indices' },
  'Volatility 50 (1s) Index': { symbol: 'Volatility 50 (1s) Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 240000.00, spreadPips: 2.0, category: 'Indices' },
  'Volatility 75 (1s) Index': { symbol: 'Volatility 75 (1s) Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5400.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 100 (1s) Index': { symbol: 'Volatility 100 (1s) Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 1100.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 150 (1s) Index': { symbol: 'Volatility 150 (1s) Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 320.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 200 (1s) Index': { symbol: 'Volatility 200 (1s) Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 800.00, spreadPips: 1.5, category: 'Indices' },
  'Volatility 250 (1s) Index': { symbol: 'Volatility 250 (1s) Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 450.00, spreadPips: 1.5, category: 'Indices' },
  'Boom 300 Index': { symbol: 'Boom 300 Index', digits: 3, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 2500.000, spreadPips: 1.5, category: 'Indices' },
  'Boom 500 Index': { symbol: 'Boom 500 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 4100.0000, spreadPips: 1.5, category: 'Indices' },
  'Boom 600 Index': { symbol: 'Boom 600 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 4500.0000, spreadPips: 1.5, category: 'Indices' },
  'Boom 900 Index': { symbol: 'Boom 900 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 6000.0000, spreadPips: 1.5, category: 'Indices' },
  'Boom 1000 Index': { symbol: 'Boom 1000 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 14500.0000, spreadPips: 1.5, category: 'Indices' },
  'Crash 300 Index': { symbol: 'Crash 300 Index', digits: 3, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 1800.000, spreadPips: 1.5, category: 'Indices' },
  'Crash 500 Index': { symbol: 'Crash 500 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 3600.0000, spreadPips: 1.5, category: 'Indices' },
  'Crash 600 Index': { symbol: 'Crash 600 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 4200.0000, spreadPips: 1.5, category: 'Indices' },
  'Crash 900 Index': { symbol: 'Crash 900 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 5200.0000, spreadPips: 1.5, category: 'Indices' },
  'Crash 1000 Index': { symbol: 'Crash 1000 Index', digits: 4, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 5800.0000, spreadPips: 1.5, category: 'Indices' },
  'Step Index': { symbol: 'Step Index', digits: 1, pipSize: 0.1, pipValuePerLot: 1.0, defaultPrice: 8450.0, spreadPips: 1.0, category: 'Indices' },
  'Step Index 200': { symbol: 'Step Index 200', digits: 1, pipSize: 0.1, pipValuePerLot: 1.0, defaultPrice: 8200.0, spreadPips: 1.0, category: 'Indices' },
  'Step Index 300': { symbol: 'Step Index 300', digits: 1, pipSize: 0.1, pipValuePerLot: 1.0, defaultPrice: 7900.0, spreadPips: 1.0, category: 'Indices' },
  'Step Index 400': { symbol: 'Step Index 400', digits: 1, pipSize: 0.1, pipValuePerLot: 1.0, defaultPrice: 7600.0, spreadPips: 1.0, category: 'Indices' },
  'Step Index 500': { symbol: 'Step Index 500', digits: 1, pipSize: 0.1, pipValuePerLot: 1.0, defaultPrice: 7200.0, spreadPips: 1.0, category: 'Indices' },
  'Jump 10 Index': { symbol: 'Jump 10 Index', digits: 2, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 95000.00, spreadPips: 2.0, category: 'Indices' },
  'Jump 25 Index': { symbol: 'Jump 25 Index', digits: 2, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 98000.00, spreadPips: 2.0, category: 'Indices' },
  'Jump 50 Index': { symbol: 'Jump 50 Index', digits: 2, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 102000.00, spreadPips: 2.0, category: 'Indices' },
  'Jump 75 Index': { symbol: 'Jump 75 Index', digits: 2, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 112000.00, spreadPips: 2.0, category: 'Indices' },
  'Jump 100 Index': { symbol: 'Jump 100 Index', digits: 2, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 105000.00, spreadPips: 2.0, category: 'Indices' },
  'Range Break 100 Index': { symbol: 'Range Break 100 Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 8500.00, spreadPips: 1.5, category: 'Indices' },
  'Range Break 200 Index': { symbol: 'Range Break 200 Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 6200.00, spreadPips: 1.5, category: 'Indices' },
  'DEX 600 UP Index': { symbol: 'DEX 600 UP Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5000.00, spreadPips: 1.5, category: 'Indices' },
  'DEX 600 DOWN Index': { symbol: 'DEX 600 DOWN Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5000.00, spreadPips: 1.5, category: 'Indices' },
  'DEX 900 UP Index': { symbol: 'DEX 900 UP Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5000.00, spreadPips: 1.5, category: 'Indices' },
  'DEX 900 DOWN Index': { symbol: 'DEX 900 DOWN Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5000.00, spreadPips: 1.5, category: 'Indices' },
  'DEX 1500 UP Index': { symbol: 'DEX 1500 UP Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5000.00, spreadPips: 1.5, category: 'Indices' },
  'DEX 1500 DOWN Index': { symbol: 'DEX 1500 DOWN Index', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5000.00, spreadPips: 1.5, category: 'Indices' },
  'Drift Switch Index 10': { symbol: 'Drift Switch Index 10', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 1000.00, spreadPips: 1.5, category: 'Indices' },
  'Drift Switch Index 20': { symbol: 'Drift Switch Index 20', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 1000.00, spreadPips: 1.5, category: 'Indices' },
  'Drift Switch Index 30': { symbol: 'Drift Switch Index 30', digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 1000.00, spreadPips: 1.5, category: 'Indices' },
};

const SYMBOL_SPECS_CASE_INSENSITIVE: Record<string, SymbolSpec> = Object.fromEntries(
  Object.entries(SYMBOL_SPECS).map(([k, v]) => [k.toUpperCase(), v])
);

const SYMBOL_SPECS_COMPACT: Record<string, SymbolSpec> = Object.fromEntries(
  Object.entries(SYMBOL_SPECS).map(([k, v]) => [k.toUpperCase().replace(/[^A-Z0-9]/g, ''), v])
);

export function getSymbolSpec(symbol: string): SymbolSpec {
  const trimmed = String(symbol || '').trim();
  if (!trimmed) {
    return { symbol: 'EURUSD', digits: 5, pipSize: 0.0001, pipValuePerLot: 10, defaultPrice: 1.1, spreadPips: 1.2, category: 'Forex' };
  }
  if (SYMBOL_SPECS[trimmed]) return SYMBOL_SPECS[trimmed];
  const upper = trimmed.toUpperCase();
  if (SYMBOL_SPECS_CASE_INSENSITIVE[upper]) return SYMBOL_SPECS_CASE_INSENSITIVE[upper];

  const compact = upper.replace(/[^A-Z0-9]/g, '');
  if (SYMBOL_SPECS_COMPACT[compact]) return SYMBOL_SPECS_COMPACT[compact];

  // Match prefix even with broker suffix (e.g. "Volatility 75 Index.m", "Boom 1000 Index-pro")
  for (const [kUpper, spec] of Object.entries(SYMBOL_SPECS_CASE_INSENSITIVE)) {
    if (upper.startsWith(kUpper) || compact.startsWith(kUpper.replace(/[^A-Z0-9]/g, ''))) {
      return spec;
    }
  }

  if (/\b(?:STEP|BOOM|CRASH|VOLATILITY|JUMP|RANGE\s*BREAK|DEX|DRIFT\s*SWITCH)\b/i.test(upper)) {
    if (upper.includes('STEP')) {
      return { symbol: trimmed, digits: 1, pipSize: 0.1, pipValuePerLot: 1.0, defaultPrice: 8000.0, spreadPips: 1.0, category: 'Indices' };
    }
    if (upper.includes('BOOM') || upper.includes('CRASH')) {
      const d = upper.includes('300') ? 3 : 4;
      return { symbol: trimmed, digits: d, pipSize: 0.01, pipValuePerLot: 0.1, defaultPrice: 4000.0, spreadPips: 1.5, category: 'Indices' };
    }
    return { symbol: trimmed, digits: 2, pipSize: 0.1, pipValuePerLot: 0.1, defaultPrice: 5000.0, spreadPips: 1.5, category: 'Indices' };
  }

  if (upper.includes('JPY')) {
    return { symbol: upper, digits: 3, pipSize: 0.01, pipValuePerLot: 6.7, defaultPrice: 150.0, spreadPips: 1.2, category: 'Forex' };
  }
  if (upper.includes('XAU') || upper.includes('GOLD')) {
    return { symbol: upper, digits: 2, pipSize: 0.1, pipValuePerLot: 10, defaultPrice: 2650.0, spreadPips: 2.5, category: 'Métaux' };
  }
  if (upper.includes('US30') || upper.includes('NAS100') || upper.includes('GER40') || upper.includes('DE40') || upper.includes('SPX')) {
    return { symbol: upper, digits: 1, pipSize: 1.0, pipValuePerLot: 1.0, defaultPrice: 20000.0, spreadPips: 2.0, category: 'Indices' };
  }
  if (upper.includes('BTC') || upper.includes('ETH') || upper.includes('SOL')) {
    return { symbol: upper, digits: 2, pipSize: 1.0, pipValuePerLot: 1.0, defaultPrice: 50000.0, spreadPips: 10.0, category: 'Crypto' };
  }
  return { symbol: upper, digits: 5, pipSize: 0.0001, pipValuePerLot: 10, defaultPrice: 1.1, spreadPips: 1.2, category: 'Forex' };
}

export interface LotCalcInput {
  masterLot: number;
  masterBalance: number;
  masterEquity: number;
  clientBalance: number;
  clientEquity: number;
  lotMode: LotMode;
  lotValue: number;
  maxLot: number;
  riskBasis: RiskBasis;
  investorRiskLevel?: number;
  symbol: string;
  entryPrice: number;
  slPrice: number | null;
}

export interface LotCalcResult {
  lot: number;
  rawLot: number;
  clamped: boolean;
  formulaSummary: string;
}

export function roundLot(value: number, maxLot = 50): { lot: number; clamped: boolean } {
  const safeMax = Math.max(0.01, maxLot);
  const rounded = Math.round(value * 100) / 100;
  if (rounded < 0.01) return { lot: 0.01, clamped: true };
  if (rounded > safeMax) return { lot: Math.round(safeMax * 100) / 100, clamped: true };
  return { lot: rounded, clamped: false };
}

export function calculateClientLot(input: LotCalcInput): LotCalcResult {
  const spec = getSymbolSpec(input.symbol);
  const capital = input.riskBasis === 'equity' ? input.clientEquity : input.clientBalance;
  const masterCapital = input.riskBasis === 'equity' ? input.masterEquity : input.masterBalance;
  const riskFactor = input.investorRiskLevel && input.investorRiskLevel > 0 ? input.investorRiskLevel : 1.0;
  let rawLot = input.masterLot;
  let formulaSummary = '';

  switch (input.lotMode) {
    case 'fixed': {
      rawLot = input.lotValue;
      formulaSummary = `Lot fixe configuré (${input.lotValue.toFixed(2)})`;
      break;
    }
    case 'multiplier': {
      rawLot = input.masterLot * input.lotValue * riskFactor;
      formulaSummary = `${input.masterLot.toFixed(2)} × ${input.lotValue.toFixed(2)}x × risque ${riskFactor.toFixed(2)}x`;
      break;
    }
    case 'risk_percent': {
      const effectivePct = input.lotValue * riskFactor;
      const riskAmount = Math.max(0, capital) * (effectivePct / 100);
      if (input.slPrice && input.slPrice > 0 && input.entryPrice > 0 && Math.abs(input.entryPrice - input.slPrice) > 0) {
        const slDistance = Math.abs(input.entryPrice - input.slPrice);
        const slPips = slDistance / spec.pipSize;
        const riskPerLot = Math.max(0.01, slPips * spec.pipValuePerLot);
        rawLot = riskAmount / riskPerLot;
        formulaSummary = `${effectivePct.toFixed(2)}% de ${capital.toFixed(0)} ($${riskAmount.toFixed(0)}) / ${slPips.toFixed(1)} pips SL`;
      } else {
        rawLot = riskAmount / (50 * spec.pipValuePerLot);
        formulaSummary = `${effectivePct.toFixed(2)}% risque (réf. 50 pips sans SL)`;
      }
      break;
    }
    case 'proportional': {
      const safeMaster = Math.max(100, masterCapital);
      const ratio = Math.max(0, capital) / safeMaster;
      const baseFactor = input.lotValue > 0 ? input.lotValue : 1;
      rawLot = input.masterLot * ratio * baseFactor * riskFactor;
      formulaSummary = `MAM ${input.masterLot.toFixed(2)} × (${capital.toFixed(0)}/${safeMaster.toFixed(0)}) × risque ${riskFactor.toFixed(2)}x`;
      break;
    }
  }

  const { lot, clamped } = roundLot(rawLot, input.maxLot);
  return { lot, rawLot, clamped, formulaSummary };
}

export function isBuyDirection(orderType: OrderType): boolean {
  return orderType === 'BUY' || orderType === 'BUY_LIMIT' || orderType === 'BUY_STOP';
}

export function isPendingOrder(orderType: OrderType): boolean {
  return orderType !== 'BUY' && orderType !== 'SELL';
}

export function validateSignalPrices(params: {
  orderType: OrderType;
  entryPrice: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tpTargets?: (number | null)[];
}): string | null {
  const { orderType, entryPrice, sl, tp1, tp2, tp3, tpTargets } = params;
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
    return "Le prix d'entrée doit être strictement positif.";
  }
  const buy = isBuyDirection(orderType);

  if (sl !== null && sl > 0) {
    if (buy && sl >= entryPrice) {
      return "Pour un ordre d'achat (BUY), le Stop Loss doit être inférieur au prix d'entrée.";
    }
    if (!buy && sl <= entryPrice) {
      return "Pour un ordre de vente (SELL), le Stop Loss doit être supérieur au prix d'entrée.";
    }
  }

  const rawList = tpTargets && tpTargets.length > 0 ? tpTargets : [tp1, tp2, tp3];
  const tps = rawList.filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
  for (const tp of tps) {
    if (buy && tp <= entryPrice) {
      return "Pour un ordre d'achat (BUY), tous les Take Profits doivent être supérieurs au prix d'entrée.";
    }
    if (!buy && tp >= entryPrice) {
      return "Pour un ordre de vente (SELL), tous les Take Profits doivent être inférieurs au prix d'entrée.";
    }
  }

  for (let i = 1; i < tps.length; i++) {
    const prev = tps[i - 1];
    const curr = tps[i];
    if (buy && curr <= prev) {
      return `TP${i + 1} doit être supérieur à TP${i} sur un achat.`;
    }
    if (!buy && curr >= prev) {
      return `TP${i + 1} doit être inférieur à TP${i} sur une vente.`;
    }
  }

  return null;
}

export function computeFloatingPnL(params: {
  symbol: string;
  orderType: OrderType;
  lot: number;
  entryPrice: number;
  currentPrice: number;
}): number {
  const spec = getSymbolSpec(params.symbol);
  const diff = isBuyDirection(params.orderType)
    ? params.currentPrice - params.entryPrice
    : params.entryPrice - params.currentPrice;
  const pips = diff / spec.pipSize;
  return Number((pips * spec.pipValuePerLot * params.lot).toFixed(2));
}

export interface TpLeg {
  tpIndex: number;
  tpLabel: string;
  tpPrice: number | null;
  lot: number;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tpTargets?: number[];
}

export function splitLotAcrossLegs(totalLot: number, count: number): number[] {
  const n = Math.max(1, Math.floor(count));
  const totalSteps = Math.max(1, Math.round(Math.max(0.01, totalLot) * 100));
  const activeCount = Math.min(n, totalSteps);
  const baseSteps = Math.floor(totalSteps / activeCount);
  const remainder = totalSteps % activeCount;
  const lots: number[] = [];
  for (let i = 0; i < activeCount; i++) {
    const steps = baseSteps + (i < remainder ? 1 : 0);
    lots.push(Number((steps / 100).toFixed(2)));
  }
  return lots;
}

export function buildTpLegs(params: {
  totalLot: number;
  tpMode: TpMode;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tpTargets?: (number | null)[];
  maxLot?: number;
}): TpLeg[] {
  const safeMax = params.maxLot && params.maxLot > 0 ? params.maxLot : 1000;
  const normalizedTotal = roundLot(params.totalLot, safeMax).lot;

  const sourceList =
    params.tpTargets && params.tpTargets.length > 0
      ? params.tpTargets
      : [params.tp1, params.tp2, params.tp3];

  const entered: Array<{ index: number; label: string; price: number }> = [];
  sourceList.forEach((val, idx) => {
    if (val !== null && Number.isFinite(val) && val > 0) {
      entered.push({
        index: idx + 1,
        label: `TP${idx + 1}`,
        price: val,
      });
    }
  });

  if (entered.length === 0) {
    return [
      {
        tpIndex: 1,
        tpLabel: '',
        tpPrice: null,
        lot: normalizedTotal,
        tp1: null,
        tp2: null,
        tp3: null,
        tpTargets: [],
      },
    ];
  }

  if (entered.length === 1) {
    const only = entered[0];
    return [
      {
        tpIndex: only.index,
        tpLabel: only.label,
        tpPrice: only.price,
        lot: normalizedTotal,
        tp1: only.price,
        tp2: null,
        tp3: null,
        tpTargets: [only.price],
      },
    ];
  }

  if (params.tpMode === 'partial_close') {
    const furthest = entered[entered.length - 1];
    return [
      {
        tpIndex: 1,
        tpLabel: `Partiel ${entered.map((e) => e.label).join('/')}`,
        tpPrice: furthest.price,
        lot: normalizedTotal,
        tp1: entered[0]?.price ?? null,
        tp2: entered[1]?.price ?? null,
        tp3: entered[2]?.price ?? null,
        tpTargets: entered.map((e) => e.price),
      },
    ];
  }

  if (params.tpMode === 'full_lot') {
    return entered.map((e) => ({
      tpIndex: e.index,
      tpLabel: e.label,
      tpPrice: e.price,
      lot: normalizedTotal,
      tp1: e.price,
      tp2: null,
      tp3: null,
      tpTargets: [e.price],
    }));
  }

  // split_lot: divide totalLot across entered TPs with exact sum preservation (0.01 step)
  const totalSteps = Math.max(1, Math.round(normalizedTotal * 100));
  const activeCount = Math.min(entered.length, totalSteps);
  const selectedTargets =
    activeCount === entered.length
      ? entered
      : activeCount === 1
        ? [entered[0]]
        : entered.slice(0, activeCount);

  const baseSteps = Math.floor(totalSteps / activeCount);
  const remainder = totalSteps % activeCount;

  const legs: TpLeg[] = [];
  for (let i = 0; i < activeCount; i++) {
    const target = selectedTargets[i];
    const legSteps = baseSteps + (i < remainder ? 1 : 0);
    const legLot = Number((legSteps / 100).toFixed(2));
    legs.push({
      tpIndex: target.index,
      tpLabel: target.label,
      tpPrice: target.price,
      lot: legLot,
      tp1: target.price,
      tp2: null,
      tp3: null,
      tpTargets: [target.price],
    });
  }
  return legs;
}

export interface MasterZonePlannedOrder {
  zoneRole: 'min' | 'mid' | 'max';
  zoneLabel: string;
  orderType: OrderType;
  entryPrice: number;
  lot: number;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tpTargets: number[];
  tpLabel: string;
}

export function buildMasterZonePlannedOrders(params: {
  symbol: string;
  action: 'BUY' | 'SELL';
  entryMin: number;
  entryMax: number;
  marketRef: number;
  masterLot: number;
  tpMode: TpMode;
  tpTargets: number[];
  sl: number | null;
}): { orders: MasterZonePlannedOrder[]; error: string | null } {
  const spec = getSymbolSpec(params.symbol);
  const digits = spec.digits;
  const minDelta = Math.pow(10, -digits) * 0.5;
  const roundPrice = (v: number) => Number(v.toFixed(digits));

  if (!Number.isFinite(params.entryMin) || !Number.isFinite(params.entryMax) || params.entryMin <= 0 || params.entryMax <= 0) {
    return { orders: [], error: "Les bornes Entrée Min et Entrée Max doivent être strictement positives." };
  }

  const zMin = roundPrice(Math.min(params.entryMin, params.entryMax));
  const zMax = roundPrice(Math.max(params.entryMin, params.entryMax));
  const zMid = roundPrice((zMin + zMax) / 2);

  const rawPoints: Array<{ role: 'min' | 'mid' | 'max'; label: string; price: number }> =
    Math.abs(zMax - zMin) <= minDelta
      ? [{ role: 'min', label: 'Unique', price: zMin }]
      : [
          { role: 'min', label: 'Min', price: zMin },
          { role: 'mid', label: 'Milieu', price: zMid },
          { role: 'max', label: 'Max', price: zMax },
        ];

  const ref = Number.isFinite(params.marketRef) && params.marketRef > 0 ? params.marketRef : zMid;
  const sortedByProximity = [...rawPoints].sort((a, b) => {
    const distDiff = Math.abs(a.price - ref) - Math.abs(b.price - ref);
    if (Math.abs(distDiff) > minDelta) return distDiff;
    return params.action === 'BUY' ? b.price - a.price : a.price - b.price;
  });

  const cleanTps = params.tpTargets
    .filter((v) => Number.isFinite(v) && v > 0)
    .map((v) => roundPrice(v));
  if (params.action === 'BUY') {
    cleanTps.sort((a, b) => a - b);
  } else {
    cleanTps.sort((a, b) => b - a);
  }

  const sl = params.sl !== null && Number.isFinite(params.sl) && params.sl > 0 ? roundPrice(params.sl) : null;
  const validCandidates: Array<{
    role: 'min' | 'mid' | 'max';
    zoneLabel: string;
    price: number;
    orderType: OrderType;
    assignedTps: number[];
    tpLabel: string;
  }> = [];
  const errors: string[] = [];

  for (let rank = 0; rank < sortedByProximity.length; rank++) {
    const pt = sortedByProximity[rank];
    const orderType: OrderType =
      params.action === 'BUY'
        ? pt.price < ref
          ? 'BUY_LIMIT'
          : 'BUY_STOP'
        : pt.price > ref
          ? 'SELL_LIMIT'
          : 'SELL_STOP';

    let assignedTps: number[] = [];
    let tpLabel = '';

    if (cleanTps.length > 0) {
      if (params.tpMode === 'partial_close' && cleanTps.length > sortedByProximity.length && rank === sortedByProximity.length - 1) {
        // Attach TP3..TPN to the furthest entry when partial_close is selected and user defined >3 TPs
        assignedTps = cleanTps.slice(rank);
        tpLabel = assignedTps.map((_, idx) => `TP${rank + idx + 1}`).join('/');
      } else {
        const tpIdx = Math.min(rank, cleanTps.length - 1);
        assignedTps = [cleanTps[tpIdx]];
        tpLabel = `TP${tpIdx + 1}`;
      }
    }

    const err = validateSignalPrices({
      orderType,
      entryPrice: pt.price,
      sl,
      tp1: assignedTps[0] ?? null,
      tp2: assignedTps[1] ?? null,
      tp3: assignedTps[2] ?? null,
      tpTargets: assignedTps,
    });

    if (err) {
      errors.push(`Zone ${pt.label} (${pt.price.toFixed(digits)}): ${err}`);
    } else {
      validCandidates.push({
        role: pt.role,
        zoneLabel: pt.label,
        price: pt.price,
        orderType,
        assignedTps,
        tpLabel,
      });
    }
  }

  if (validCandidates.length === 0) {
    return {
      orders: [],
      error: errors[0] || "Aucun des niveaux de la zone d'entrée ne respecte les règles SL/TP.",
    };
  }

  const zoneLots =
    params.tpMode === 'full_lot'
      ? validCandidates.map(() => Number(Math.max(0.01, params.masterLot).toFixed(2)))
      : splitLotAcrossLegs(params.masterLot, validCandidates.length);

  return {
    orders: validCandidates.map((c, idx) => ({
      zoneRole: c.role,
      zoneLabel: c.zoneLabel,
      orderType: c.orderType,
      entryPrice: c.price,
      lot: zoneLots[idx] ?? Number(Math.max(0.01, params.masterLot).toFixed(2)),
      sl,
      tp1: c.assignedTps[0] ?? null,
      tp2: c.assignedTps[1] ?? null,
      tp3: c.assignedTps[2] ?? null,
      tpTargets: c.assignedTps,
      tpLabel: c.tpLabel,
    })),
    error: null,
  };
}


