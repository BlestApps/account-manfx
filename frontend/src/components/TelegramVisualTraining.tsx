import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  Image as ImageIcon,
  Plus,
  Power,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { api, formatDateTime, readPaymentProofFile } from '../lib/api';
import { getSymbolSpec } from '../shared/lotCalculator';
import type {
  TelegramChannel,
  TelegramMessageRecord,
  TelegramParseSource,
  TelegramParsedSignal,
  TelegramVisualExample,
  TelegramVisualExampleKind,
} from '../types';

const VISUAL_SYMBOL_SUGGESTIONS = [
  'XAUUSD',
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'US30',
  'NAS100',
  'BTCUSD',
  'Volatility 75 Index',
  'Volatility 75 (1s) Index',
  'Volatility 100 Index',
  'Boom 1000 Index',
  'Boom 500 Index',
  'Crash 1000 Index',
  'Crash 500 Index',
  'Step Index',
  'Jump 75 Index',
];

const IMAGE_KIND_LABELS: Record<TelegramVisualExampleKind, string> = {
  chart: 'Graphique MT5 / TradingView',
  text_card: 'Carte texte de signal',
  non_signal: 'Contre-exemple hors-signal',
};

export interface VisualSetupFormRow {
  action: 'BUY' | 'SELL';
  execution_kind: 'MARKET' | 'LIMIT' | 'STOP';
  entry_price: string;
  sl: string;
  tp_targets_text: string;
  label: string;
}

export interface VisualGroundTruthFormState {
  imageKind: TelegramVisualExampleKind;
  symbol: string;
  action: 'BUY' | 'SELL';
  executionKind: 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE';
  entryMin: string;
  entryMax: string;
  sl: string;
  tpTargetsText: string;
  chartCurrentPrice: string;
  rejectionReason: string;
  visualNotes: string;
  setups: VisualSetupFormRow[];
}

function formatNumberListText(nums: Array<number | null | undefined>): string {
  return nums
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
    .join(', ');
}

function parseNumberListText(text: string): number[] {
  return text
    .split(/[,;/\s]+/)
    .map((part) => Number(part.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
}

export function parsedSignalToVisualForm(
  parsed: TelegramParsedSignal | null | undefined,
  fallbackNotes = ''
): VisualGroundTruthFormState {
  const inferredKind: TelegramVisualExampleKind =
    parsed?.image_kind === 'text_card'
      ? 'text_card'
      : parsed?.image_kind === 'non_signal' && !parsed?.is_valid_signal
        ? 'non_signal'
        : parsed && !parsed.is_valid_signal && !parsed.symbol
          ? 'non_signal'
          : 'chart';

  const tps =
    parsed?.tp_targets && parsed.tp_targets.length > 0
      ? parsed.tp_targets
      : [parsed?.tp1, parsed?.tp2, parsed?.tp3].filter((v): v is number => v !== null && v !== undefined);

  const setups: VisualSetupFormRow[] = Array.isArray(parsed?.setups)
    ? parsed!.setups.map((s) => ({
        action: s.action === 'SELL' ? 'SELL' : 'BUY',
        execution_kind: s.execution_kind === 'MARKET' || s.execution_kind === 'STOP' ? s.execution_kind : 'LIMIT',
        entry_price: s.entry_price ? String(s.entry_price) : '',
        sl: s.sl ? String(s.sl) : '',
        tp_targets_text: formatNumberListText(
          s.tp_targets && s.tp_targets.length > 0 ? s.tp_targets : [s.tp1, s.tp2, s.tp3]
        ),
        label: s.label || '',
      }))
    : [];

  return {
    imageKind: inferredKind,
    symbol: parsed?.symbol || '',
    action: parsed?.action === 'SELL' ? 'SELL' : 'BUY',
    executionKind: parsed?.execution_kind || 'MARKET',
    entryMin: parsed?.entry_min !== null && parsed?.entry_min !== undefined ? String(parsed.entry_min) : '',
    entryMax: parsed?.entry_max !== null && parsed?.entry_max !== undefined ? String(parsed.entry_max) : '',
    sl: parsed?.sl !== null && parsed?.sl !== undefined ? String(parsed.sl) : '',
    tpTargetsText: formatNumberListText(tps),
    chartCurrentPrice:
      parsed?.chart_current_price !== null && parsed?.chart_current_price !== undefined
        ? String(parsed.chart_current_price)
        : '',
    rejectionReason: parsed?.rejection_reason || parsed?.decision_reason || '',
    visualNotes: fallbackNotes || parsed?.notes || '',
    setups,
  };
}

export function buildEmptyVisualForm(): VisualGroundTruthFormState {
  return {
    imageKind: 'chart',
    symbol: '',
    action: 'BUY',
    executionKind: 'LIMIT',
    entryMin: '',
    entryMax: '',
    sl: '',
    tpTargetsText: '',
    chartCurrentPrice: '',
    rejectionReason: '',
    visualNotes: '',
    setups: [],
  };
}

export function visualFormToExpectedPayload(form: VisualGroundTruthFormState): Record<string, unknown> {
  if (form.imageKind === 'non_signal') {
    return {
      is_valid_signal: false,
      should_save_signal: false,
      image_kind: 'non_signal',
      rejection_reason:
        form.rejectionReason.trim() ||
        form.visualNotes.trim() ||
        'Image hors-signal (bilan, publicité ou capture non exploitable).',
      decision_reason:
        form.rejectionReason.trim() || form.visualNotes.trim() || 'Contre-exemple hors-signal.',
      notes: form.visualNotes.trim(),
    };
  }

  const tpTargets = parseNumberListText(form.tpTargetsText);
  const toNumOrNull = (val: string): number | null => {
    const clean = val.trim();
    if (!clean) return null;
    const n = Number(clean);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const setupsPayload =
    form.imageKind === 'chart'
      ? form.setups
          .map((s, idx) => {
            const entry = toNumOrNull(s.entry_price);
            if (entry === null) return null;
            const rowTps = parseNumberListText(s.tp_targets_text);
            return {
              action: s.action,
              execution_kind: s.execution_kind,
              entry_price: entry,
              sl: toNumOrNull(s.sl),
              tp_targets: rowTps,
              tp1: rowTps[0] ?? null,
              tp2: rowTps[1] ?? null,
              tp3: rowTps[2] ?? null,
              label: s.label.trim() || `Zone ${idx + 1}`,
            };
          })
          .filter(Boolean)
      : [];

  return {
    is_valid_signal: true,
    should_save_signal: true,
    image_kind: form.imageKind,
    symbol: form.symbol.trim(),
    action: form.action,
    execution_kind: form.executionKind,
    entry_min: toNumOrNull(form.entryMin),
    entry_max: toNumOrNull(form.entryMax),
    sl: toNumOrNull(form.sl),
    tp_targets: tpTargets,
    tp1: tpTargets[0] ?? null,
    tp2: tpTargets[1] ?? null,
    tp3: tpTargets[2] ?? null,
    chart_current_price: toNumOrNull(form.chartCurrentPrice),
    setups: setupsPayload,
    notes: form.visualNotes.trim(),
  };
}

export const ProtectedVisualImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
  onClick?: () => void;
}> = ({ src, alt, className = '', onClick }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setFailed(false);
    setObjectUrl(null);
    api
      .fetchProtectedImageUrl(src)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setObjectUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src]);

  if (failed) {
    return (
      <div className="flex items-center justify-center text-[11px] text-slate-400 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded p-2">
        Image indisponible
      </div>
    );
  }

  if (!objectUrl) {
    return (
      <div className="flex items-center justify-center text-[11px] text-slate-400 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded p-2 animate-pulse">
        Chargement...
      </div>
    );
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      onClick={onClick}
      className={className}
    />
  );
};

export const TelegramVisualGroundTruthEditor: React.FC<{
  value: VisualGroundTruthFormState;
  onChange: (next: VisualGroundTruthFormState) => void;
}> = ({ value, onChange }) => {
  const update = (patch: Partial<VisualGroundTruthFormState>) => onChange({ ...value, ...patch });

  const addSetupRow = () => {
    update({
      setups: [
        ...value.setups,
        {
          action: value.action,
          execution_kind: value.executionKind === 'ZONE' ? 'LIMIT' : value.executionKind,
          entry_price: value.entryMin || '',
          sl: value.sl || '',
          tp_targets_text: value.tpTargetsText || '',
          label: `Zone ${value.setups.length + 1}`,
        },
      ],
    });
  };

  return (
    <div className="space-y-3 text-xs">
      <datalist id="telegram-visual-symbol-list">
        {VISUAL_SYMBOL_SUGGESTIONS.map((sym) => (
          <option key={sym} value={sym} />
        ))}
      </datalist>

      <div>
        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
          Type de capture image
        </label>
        <div className="grid grid-cols-3 gap-1.5">
          {(['chart', 'text_card', 'non_signal'] as TelegramVisualExampleKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => update({ imageKind: k })}
              className={`px-2 py-1.5 text-[11px] font-medium rounded-lg border text-center transition-colors ${
                value.imageKind === k
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {k === 'chart' ? 'Graphique MT5' : k === 'text_card' ? 'Carte texte' : 'Hors-signal'}
            </button>
          ))}
        </div>
      </div>

      {value.imageKind === 'non_signal' ? (
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
            Motif de rejet attendu (pour ignorer ce type d’image à l’avenir)
          </label>
          <input
            type="text"
            value={value.rejectionReason}
            onChange={(e) => update({ rejectionReason: e.target.value })}
            placeholder="Ex: Bilan de gains MT5 bleu ou affiche publicitaire VIP"
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Symbole MT5 / Deriv *
              </label>
              <input
                type="text"
                list="telegram-visual-symbol-list"
                value={value.symbol}
                onChange={(e) => update({ symbol: e.target.value })}
                placeholder="Ex: XAUUSD, Boom 1000 Index"
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Direction *
              </label>
              <select
                value={value.action}
                onChange={(e) => update({ action: e.target.value === 'SELL' ? 'SELL' : 'BUY' })}
                className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              >
                <option value="BUY">BUY (Achat)</option>
                <option value="SELL">SELL (Vente)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Mode d’exécution
              </label>
              <select
                value={value.executionKind}
                onChange={(e) =>
                  update({
                    executionKind: e.target.value as 'MARKET' | 'LIMIT' | 'STOP' | 'ZONE',
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              >
                <option value="MARKET">MARKET (Exécution immédiate)</option>
                <option value="LIMIT">LIMIT (Ordre limite)</option>
                <option value="STOP">STOP (Ordre stop)</option>
                <option value="ZONE">ZONE (Plage Min – Max)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Entrée Min / Prix
              </label>
              <input
                type="number"
                step="any"
                value={value.entryMin}
                onChange={(e) => update({ entryMin: e.target.value })}
                placeholder="Vide si Market"
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Entrée Max (si zone)
              </label>
              <input
                type="number"
                step="any"
                value={value.entryMax}
                onChange={(e) => update({ entryMax: e.target.value })}
                placeholder="Optionnel"
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Stop Loss (SL)
              </label>
              <input
                type="number"
                step="any"
                value={value.sl}
                onChange={(e) => update({ sl: e.target.value })}
                placeholder="Ex: 2635"
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Prix actuel graphe
              </label>
              <input
                type="number"
                step="any"
                value={value.chartCurrentPrice}
                onChange={(e) => update({ chartCurrentPrice: e.target.value })}
                placeholder="Opt. axe droit"
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              Take Profits attendus (TP1, TP2, TP3… séparés par des virgules)
            </label>
            <input
              type="text"
              value={value.tpTargetsText}
              onChange={(e) => update({ tpTargetsText: e.target.value })}
              placeholder="Ex: 2665, 2678, 2695"
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
            />
          </div>

          {value.imageKind === 'chart' && (
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Zones / Setups multi-niveaux sur graphique ({value.setups.length})
                </span>
                <button
                  type="button"
                  onClick={addSetupRow}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  Ajouter zone
                </button>
              </div>
              {value.setups.length > 0 && (
                <div className="space-y-1.5">
                  {value.setups.map((s, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-1.5 items-center p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]"
                    >
                      <select
                        value={s.action}
                        onChange={(e) => {
                          const next = [...value.setups];
                          next[idx] = { ...s, action: e.target.value === 'SELL' ? 'SELL' : 'BUY' };
                          update({ setups: next });
                        }}
                        className="col-span-2 px-1.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                      >
                        <option value="BUY">BUY</option>
                        <option value="SELL">SELL</option>
                      </select>
                      <select
                        value={s.execution_kind}
                        onChange={(e) => {
                          const next = [...value.setups];
                          next[idx] = {
                            ...s,
                            execution_kind: e.target.value as 'MARKET' | 'LIMIT' | 'STOP',
                          };
                          update({ setups: next });
                        }}
                        className="col-span-2 px-1.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                      >
                        <option value="LIMIT">LIMIT</option>
                        <option value="STOP">STOP</option>
                        <option value="MARKET">MARKET</option>
                      </select>
                      <input
                        type="number"
                        step="any"
                        placeholder="Entrée"
                        value={s.entry_price}
                        onChange={(e) => {
                          const next = [...value.setups];
                          next[idx] = { ...s, entry_price: e.target.value };
                          update({ setups: next });
                        }}
                        className="col-span-2 px-1.5 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                      />
                      <input
                        type="number"
                        step="any"
                        placeholder="SL"
                        value={s.sl}
                        onChange={(e) => {
                          const next = [...value.setups];
                          next[idx] = { ...s, sl: e.target.value };
                          update({ setups: next });
                        }}
                        className="col-span-2 px-1.5 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                      />
                      <input
                        type="text"
                        placeholder="TP1, TP2"
                        value={s.tp_targets_text}
                        onChange={(e) => {
                          const next = [...value.setups];
                          next[idx] = { ...s, tp_targets_text: e.target.value };
                          update({ setups: next });
                        }}
                        className="col-span-3 px-1.5 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]"
                      />
                      <button
                        type="button"
                        onClick={() => update({ setups: value.setups.filter((_, i) => i !== idx) })}
                        className="col-span-1 flex items-center justify-center p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div>
        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
          Consigne de lecture visuelle pour l’Agent IA (couleurs, repères, style du canal)
        </label>
        <textarea
          rows={2}
          value={value.visualNotes}
          onChange={(e) => update({ visualNotes: e.target.value })}
          placeholder="Ex: Rectangle vert = zone d’entrée BUY, ligne rouge pointillée = SL, lire l’actif Deriv en haut à gauche et ignorer le filigrane VIP."
          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
        />
      </div>
    </div>
  );
};

export const TelegramVisualStudioSection: React.FC<{
  canEdit: boolean;
  channels: TelegramChannel[];
  editingExample: TelegramVisualExample | null;
  onClearEditing: () => void;
  onSaved: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}> = ({ canEdit, channels, editingExample, onClearEditing, onSaved, onNotify }) => {
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState('');
  const [channelId, setChannelId] = useState<string>('');
  const [captionSample, setCaptionSample] = useState('');
  const [formState, setFormState] = useState<VisualGroundTruthFormState>(buildEmptyVisualForm);
  const [testingVision, setTestingVision] = useState(false);
  const [savingExample, setSavingExample] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    parseSource: TelegramParseSource;
    parsed: TelegramParsedSignal;
    appliedIds: number[];
    validationError: string | null;
  } | null>(null);

  useEffect(() => {
    if (!editingExample) return;
    setImageDataUrl(null);
    setImageName('');
    setChannelId(editingExample.channel_id ? String(editingExample.channel_id) : '');
    setCaptionSample(editingExample.caption_sample || '');
    setFormState({
      ...parsedSignalToVisualForm(editingExample.expected_signal, editingExample.visual_notes),
      imageKind: editingExample.image_kind,
      visualNotes: editingExample.visual_notes || '',
    });
    setTestFeedback(null);
  }, [editingExample]);

  const resetStudio = () => {
    setImageDataUrl(null);
    setImageName('');
    setChannelId('');
    setCaptionSample('');
    setFormState(buildEmptyVisualForm());
    setTestFeedback(null);
    onClearEditing();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readPaymentProofFile(file);
      setImageDataUrl(dataUrl);
      setImageName(file.name);
      setTestFeedback(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Image invalide.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleTestVision = async () => {
    if (!imageDataUrl) {
      onNotify('Importez d’abord une capture image pour tester Vision.', 'error');
      return;
    }
    setTestingVision(true);
    try {
      const res = await api.request<{
        ok: boolean;
        parse_source: TelegramParseSource;
        parsed: TelegramParsedSignal;
        validationError: string | null;
        applied_example_ids: number[];
      }>('/api/telegram/visual-examples/test', {
        method: 'POST',
        body: JSON.stringify({
          image_base64: imageDataUrl,
          caption: captionSample,
          channel_id: channelId ? Number(channelId) : null,
        }),
      });
      setTestFeedback({
        parseSource: res.parse_source,
        parsed: res.parsed,
        appliedIds: res.applied_example_ids || [],
        validationError: res.validationError,
      });
      const fromVision = parsedSignalToVisualForm(res.parsed, formState.visualNotes);
      setFormState((prev) => ({
        ...fromVision,
        visualNotes: prev.visualNotes || fromVision.visualNotes,
      }));
      onNotify(
        res.parsed.is_valid_signal
          ? `Vision a détecté ${res.parsed.symbol} ${res.parsed.action} — vérifiez ou corrigez les champs avant d’enregistrer.`
          : `Vision a classé l’image hors-signal (${res.parsed.rejection_reason || 'non-signal'}) — corrigez les champs à droite si c’est un vrai signal.`,
        res.parsed.is_valid_signal ? 'success' : 'error'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur test Vision.', 'error');
    } finally {
      setTestingVision(false);
    }
  };

  const handleSaveExample = async () => {
    if (!canEdit) return;
    if (!imageDataUrl && !editingExample) {
      onNotify('Importez une capture image à apprendre à l’Agent IA.', 'error');
      return;
    }
    setSavingExample(true);
    try {
      const res = await api.request<{ ok: boolean; example: TelegramVisualExample }>(
        '/api/telegram/visual-examples',
        {
          method: 'POST',
          body: JSON.stringify({
            ...(editingExample ? { id: editingExample.id } : {}),
            ...(imageDataUrl ? { image_base64: imageDataUrl } : {}),
            channel_id: channelId ? Number(channelId) : null,
            image_kind: formState.imageKind,
            caption_sample: captionSample,
            visual_notes: formState.visualNotes,
            expected_signal: visualFormToExpectedPayload(formState),
          }),
        }
      );
      onNotify(
        editingExample
          ? `Exemple visuel #${res.example.id} mis à jour.`
          : `Exemple visuel #${res.example.id} enregistré dans la mémoire Vision.`,
        'success'
      );
      resetStudio();
      onSaved();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur enregistrement exemple visuel.', 'error');
    } finally {
      setSavingExample(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      <div className="xl:col-span-5 space-y-3">
        {editingExample && (
          <div className="flex items-center justify-between px-3 py-2 rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50 dark:bg-blue-950/30 text-xs text-blue-800 dark:text-blue-200">
            <span>Modification de l’exemple visuel #{editingExample.id}</span>
            <button
              type="button"
              onClick={resetStudio}
              className="text-[11px] font-medium underline whitespace-nowrap"
            >
              Annuler l’édition
            </button>
          </div>
        )}

        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] p-3 space-y-2.5">
          {imageDataUrl ? (
            <div className="space-y-2">
              <img
                src={imageDataUrl}
                alt="Aperçu capture signal"
                className="w-full max-h-56 object-contain rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]"
              />
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="truncate">{imageName || 'Capture sélectionnée'}</span>
                <button
                  type="button"
                  onClick={() => {
                    setImageDataUrl(null);
                    setImageName('');
                  }}
                  className="text-red-500 hover:underline shrink-0 ml-2"
                >
                  Retirer
                </button>
              </div>
            </div>
          ) : editingExample && editingExample.has_image ? (
            <div className="space-y-2">
              <ProtectedVisualImage
                src={`/api/telegram/visual-examples/${editingExample.id}/image`}
                alt={`Exemple #${editingExample.id}`}
                className="w-full max-h-56 object-contain rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]"
              />
              <div className="text-[11px] text-slate-500">
                Image actuelle conservée · Importez un fichier ci-dessous pour la remplacer.
              </div>
            </div>
          ) : (
            <div className="py-6 text-center space-y-1.5">
              <ImageIcon className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Importez une capture d’écran de signal (graphique MT5/TradingView ou carte texte)
              </p>
              <p className="text-[11px] text-slate-400">PNG, JPG, WEBP ou GIF · Max 5 Mo</p>
            </div>
          )}

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap">
            <Upload className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            {imageDataUrl || editingExample ? 'Changer la capture' : 'Choisir une capture'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
            Portée d’apprentissage
          </label>
          <select
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          >
            <option value="">Global (partagé avec tous les canaux en repli)</option>
            {channels.map((ch) => (
              <option key={ch.id} value={String(ch.id)}>
                Canal : {ch.label} ({ch.channel_identifier})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
            Légende Telegram associée (optionnel)
          </label>
          <textarea
            rows={2}
            value={captionSample}
            onChange={(e) => setCaptionSample(e.target.value)}
            placeholder="Texte qui accompagne habituellement cette capture..."
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testingVision || savingExample || !imageDataUrl}
            onClick={handleTestVision}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            {testingVision ? 'Lecture Vision...' : 'Tester avec Vision'}
          </button>
          <button
            type="button"
            disabled={savingExample || testingVision || (!imageDataUrl && !editingExample)}
            onClick={handleSaveExample}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {savingExample
              ? 'Enregistrement...'
              : editingExample
                ? 'Mettre à jour l’exemple'
                : 'Enregistrer l’exemple visuel'}
          </button>
        </div>
      </div>

      <div className="xl:col-span-7 space-y-3">
        {testFeedback && (
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-xs space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`font-semibold inline-flex items-center gap-1.5 ${
                  testFeedback.parsed.is_valid_signal
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {testFeedback.parsed.is_valid_signal ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Pré-rempli par Vision · {testFeedback.parsed.symbol} {testFeedback.parsed.action}
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    Vision : non-signal ({testFeedback.parsed.rejection_reason || 'à corriger ci-dessous'})
                  </>
                )}
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                {testFeedback.appliedIds.length > 0
                  ? `${testFeedback.appliedIds.length} exemple(s) appliqué(s) (#${testFeedback.appliedIds.join(', #')})`
                  : 'Aucun exemple préalable'}
              </span>
            </div>
            {testFeedback.validationError && (
              <div className="text-[11px] text-red-500">{testFeedback.validationError}</div>
            )}
          </div>
        )}

        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
            Vérité terrain attendue (corrigez les valeurs exactes à enseigner à l’Agent IA)
          </div>
          <TelegramVisualGroundTruthEditor value={formState} onChange={setFormState} />
        </div>
      </div>
    </div>
  );
};

export const TelegramVisualExamplesLibrary: React.FC<{
  canEdit: boolean;
  examples: TelegramVisualExample[];
  channels: TelegramChannel[];
  onEdit: (ex: TelegramVisualExample) => void;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}> = ({ canEdit, examples, channels, onEdit, onRefresh, onNotify }) => {
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('ALL');
  const [kindFilter, setKindFilter] = useState<'ALL' | TelegramVisualExampleKind>('ALL');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [zoomExample, setZoomExample] = useState<TelegramVisualExample | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return examples.filter((ex) => {
      if (scopeFilter === 'GLOBAL' && ex.channel_id !== null) return false;
      if (scopeFilter !== 'ALL' && scopeFilter !== 'GLOBAL' && String(ex.channel_id ?? '') !== scopeFilter) {
        return false;
      }
      if (kindFilter !== 'ALL' && ex.image_kind !== kindFilter) return false;
      if (q) {
        const hay = `${ex.expected_signal.symbol} ${ex.expected_signal.action} ${ex.channel_label || ''} ${ex.channel_identifier || ''} ${ex.visual_notes} ${ex.caption_sample}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [examples, query, scopeFilter, kindFilter]);

  const handleToggleEnabled = async (ex: TelegramVisualExample) => {
    if (!canEdit) return;
    setBusyId(ex.id);
    try {
      await api.request(`/api/telegram/visual-examples/${ex.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !ex.enabled }),
      });
      onNotify(
        `Exemple visuel #${ex.id} ${!ex.enabled ? 'activé' : 'mis en pause'}.`,
        'success'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur modification exemple visuel.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (ex: TelegramVisualExample) => {
    if (!canEdit) return;
    setBusyId(ex.id);
    try {
      await api.request(`/api/telegram/visual-examples/${ex.id}`, { method: 'DELETE' });
      onNotify(`Exemple visuel #${ex.id} supprimé.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression exemple visuel.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Exemples Visuels Appris ({filtered.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Injectés automatiquement en few-shot multimodal lors de l’analyse des captures (priorité au canal, puis exemples globaux).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          >
            <option value="ALL">Toutes portées</option>
            <option value="GLOBAL">Globaux uniquement</option>
            {channels.map((ch) => (
              <option key={ch.id} value={String(ch.id)}>
                {ch.label}
              </option>
            ))}
          </select>

          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as 'ALL' | TelegramVisualExampleKind)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          >
            <option value="ALL">Tous types</option>
            <option value="chart">Graphiques MT5</option>
            <option value="text_card">Cartes texte</option>
            <option value="non_signal">Hors-signal</option>
          </select>

          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher symbole, canal, règle..."
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          Aucun exemple visuel enregistré pour le moment. Importez une capture ci-dessus ou cliquez sur « Corriger &amp; Entraîner IA » dans l’Historique Telegram.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filtered.map((ex) => {
            const sig = ex.expected_signal;
            const digits = sig.symbol ? getSymbolSpec(sig.symbol).digits : 2;
            const tps =
              sig.tp_targets && sig.tp_targets.length > 0
                ? sig.tp_targets
                : [sig.tp1, sig.tp2, sig.tp3].filter((v): v is number => v !== null);
            const isBusy = busyId === ex.id;

            return (
              <div
                key={ex.id}
                className={`p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] flex gap-3.5 ${
                  !ex.enabled ? 'opacity-60' : ''
                }`}
              >
                <div className="w-24 shrink-0 space-y-1">
                  {ex.has_image ? (
                    <button
                      type="button"
                      onClick={() => setZoomExample(ex)}
                      className="block w-24 h-20 overflow-hidden rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:opacity-90"
                      title="Agrandir la capture"
                    >
                      <ProtectedVisualImage
                        src={`/api/telegram/visual-examples/${ex.id}/image`}
                        alt={`Capture #${ex.id}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <div className="w-24 h-20 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[10px] text-slate-400">
                      Sans média
                    </div>
                  )}
                  <div className="font-mono text-[10px] text-slate-400 text-center tabular-nums">
                    {ex.use_count} util.
                  </div>
                </div>

                <div className="flex-1 min-w-0 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                      #{ex.id} ·{' '}
                      {ex.image_kind === 'non_signal' ? (
                        <span className="text-amber-600 dark:text-amber-400">Hors-signal</span>
                      ) : (
                        <>
                          {sig.symbol}{' '}
                          <span
                            className={
                              sig.action === 'BUY'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {sig.action}
                          </span>
                        </>
                      )}
                    </div>
                    <span
                      className={`text-[11px] font-medium ${
                        ex.enabled
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {ex.enabled ? 'Actif' : 'Pause'}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {ex.channel_id
                      ? `Canal ${ex.channel_label || ex.channel_identifier || `#${ex.channel_id}`}`
                      : 'Portée Globale'}{' '}
                    · {IMAGE_KIND_LABELS[ex.image_kind]} · {formatDateTime(ex.updated_at || ex.created_at)}
                  </div>

                  {ex.image_kind === 'non_signal' ? (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                      Motif : {sig.rejection_reason || 'Contre-exemple ignoré'}
                    </div>
                  ) : (
                    <div className="font-mono text-[11px] text-slate-700 dark:text-slate-200 tabular-nums">
                      {sig.execution_kind} · Entrée{' '}
                      {sig.entry_min !== null && sig.entry_max !== null && sig.entry_min !== sig.entry_max
                        ? `${sig.entry_min.toFixed(digits)}–${sig.entry_max.toFixed(digits)}`
                        : sig.entry_min !== null
                          ? sig.entry_min.toFixed(digits)
                          : 'Marché'}{' '}
                      · <span className="text-red-500">SL {sig.sl ? sig.sl.toFixed(digits) : '—'}</span> ·{' '}
                      <span className="text-emerald-600 dark:text-emerald-400">
                        TP {tps.map((v) => v.toFixed(digits)).join('/') || '—'}
                      </span>
                    </div>
                  )}

                  {ex.visual_notes && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                      Règle : {ex.visual_notes}
                    </div>
                  )}

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleEnabled(ex)}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                          ex.enabled
                            ? 'border-emerald-200 dark:border-emerald-900 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                            : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Power className="w-3 h-3" />
                        {ex.enabled ? 'Actif' : 'Pause'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onEdit(ex)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Edit3 className="w-3 h-3" />
                        Modifier
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDelete(ex)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        Supprimer
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {zoomExample && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Exemple visuel #{zoomExample.id} ·{' '}
                {zoomExample.image_kind === 'non_signal'
                  ? 'Hors-signal'
                  : `${zoomExample.expected_signal.symbol} ${zoomExample.expected_signal.action}`}
              </div>
              <button
                type="button"
                onClick={() => setZoomExample(null)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] max-h-[70vh] flex items-center justify-center overflow-auto p-2">
              <ProtectedVisualImage
                src={`/api/telegram/visual-examples/${zoomExample.id}/image`}
                alt={`Capture exemple #${zoomExample.id}`}
                className="max-w-full max-h-[64vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const TelegramVisualCorrectionModal: React.FC<{
  message: TelegramMessageRecord | null;
  channels: TelegramChannel[];
  onClose: () => void;
  onSaved: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}> = ({ message, channels, onClose, onSaved, onNotify }) => {
  const [channelId, setChannelId] = useState<string>('');
  const [captionSample, setCaptionSample] = useState('');
  const [formState, setFormState] = useState<VisualGroundTruthFormState>(buildEmptyVisualForm);
  const [testing, setTesting] = useState(false);
  const [savingMode, setSavingMode] = useState<'none' | 'apply_corrected' | 'reparse' | null>(null);

  useEffect(() => {
    if (!message) return;
    setChannelId(message.channel_id ? String(message.channel_id) : '');
    const rawText = message.raw_text || '';
    const isPlaceholder =
      rawText === '[Signal par image Telegram]' || rawText === '[Signal par capture d’écran MT5]';
    setCaptionSample(isPlaceholder ? '' : rawText);
    setFormState(parsedSignalToVisualForm(message.parsed_data, ''));
  }, [message]);

  if (!message) return null;

  const handleTestVision = async () => {
    setTesting(true);
    try {
      const res = await api.request<{
        ok: boolean;
        parsed: TelegramParsedSignal;
        applied_example_ids: number[];
      }>('/api/telegram/visual-examples/test', {
        method: 'POST',
        body: JSON.stringify({
          source_message_id: message.id,
          caption: captionSample,
          channel_id: channelId ? Number(channelId) : null,
        }),
      });
      const fromVision = parsedSignalToVisualForm(res.parsed, formState.visualNotes);
      setFormState((prev) => ({
        ...fromVision,
        visualNotes: prev.visualNotes || fromVision.visualNotes,
      }));
      onNotify(
        res.parsed.is_valid_signal
          ? `Test Vision : ${res.parsed.symbol} ${res.parsed.action} (${res.applied_example_ids.length} exemple(s) appliqué(s)).`
          : `Test Vision : non-signal (${res.parsed.rejection_reason || 'à corriger'}).`,
        res.parsed.is_valid_signal ? 'success' : 'error'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur test Vision.', 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (afterSave: 'none' | 'apply_corrected' | 'reparse') => {
    setSavingMode(afterSave);
    try {
      const res = await api.request<{
        ok: boolean;
        example: TelegramVisualExample;
        message?: TelegramMessageRecord;
      }>('/api/telegram/visual-examples', {
        method: 'POST',
        body: JSON.stringify({
          source_message_id: message.id,
          channel_id: channelId ? Number(channelId) : null,
          image_kind: formState.imageKind,
          caption_sample: captionSample,
          visual_notes: formState.visualNotes,
          expected_signal: visualFormToExpectedPayload(formState),
          after_save: afterSave,
        }),
      });
      if (afterSave === 'reparse') {
        onNotify(
          `Exemple #${res.example.id} enregistré et message #${message.id} réanalysé par Vision.`,
          'success'
        );
      } else if (afterSave === 'apply_corrected') {
        onNotify(
          `Exemple #${res.example.id} enregistré et correction appliquée au message #${message.id}.`,
          'success'
        );
      } else {
        onNotify(`Exemple visuel #${res.example.id} enregistré dans la mémoire Vision.`, 'success');
      }
      onSaved();
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.', 'error');
    } finally {
      setSavingMode(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Corriger &amp; Entraîner l’Agent IA Vision · Message #{message.id}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {message.channel_label} ({message.channel_identifier}) · Enregistrez la lecture exacte pour que les prochaines captures similaires soient parsées sans erreur.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2 flex items-center justify-center min-h-[220px] max-h-[420px] overflow-auto">
              <ProtectedVisualImage
                src={`/api/telegram/messages/${message.id}/image`}
                alt={`Capture message #${message.id}`}
                className="max-w-full max-h-[390px] object-contain rounded"
              />
            </div>

            {message.error_message && (
              <div className="p-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-200">
                Diagnostic précédent : {message.error_message}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Portée de cet exemple visuel
              </label>
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              >
                <option value="">Global (partagé avec tous les canaux en repli)</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={String(ch.id)}>
                    Ce canal : {ch.label} ({ch.channel_identifier})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Légende Telegram associée
              </label>
              <textarea
                rows={2}
                value={captionSample}
                onChange={(e) => setCaptionSample(e.target.value)}
                placeholder="Aucune légende texte..."
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <button
              type="button"
              disabled={testing || savingMode !== null}
              onClick={handleTestVision}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              {testing ? 'Analyse Vision...' : 'Re-tester avec Vision'}
            </button>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <TelegramVisualGroundTruthEditor value={formState} onChange={setFormState} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={savingMode !== null}
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={savingMode !== null}
            onClick={() => handleSave('none')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            {savingMode === 'none' ? 'Enregistrement...' : 'Enregistrer l’exemple seul'}
          </button>
          <button
            type="button"
            disabled={savingMode !== null}
            onClick={() => handleSave('reparse')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/50 disabled:opacity-50 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {savingMode === 'reparse' ? 'Réanalyse...' : 'Enregistrer & Réanalyser IA'}
          </button>
          <button
            type="button"
            disabled={savingMode !== null}
            onClick={() => handleSave('apply_corrected')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {savingMode === 'apply_corrected' ? 'Application...' : 'Enregistrer & Appliquer au message'}
          </button>
        </div>
      </div>
    </div>
  );
};
