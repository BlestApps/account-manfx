import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Cpu,
  Moon,
  RefreshCw,
  Search,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { formatMoney, formatSignedMoney } from '../lib/api';
import type { Mt5Account, TradeExecution } from '../types';

export interface CommandPaletteNavItem {
  key: string;
  label: string;
  icon: React.ReactNode;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: CommandPaletteNavItem[];
  accounts: Mt5Account[];
  trades: TradeExecution[];
  theme: 'dark' | 'light';
  onNavigate: (tabKey: string) => void;
  onSelectAccount: (acc: Mt5Account) => void;
  onSelectTrade: (trade: TradeExecution) => void;
  onToggleTheme: () => void;
  onRefresh: () => void;
  onToggleSidebar: () => void;
}

interface PaletteEntry {
  id: string;
  group: 'Navigation' | 'Actions rapides' | 'Comptes MT5' | 'Trades récents';
  label: string;
  subtitle?: string;
  meta?: string;
  metaTone?: 'positive' | 'negative' | 'neutral';
  icon: React.ReactNode;
  onSelect: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  navItems,
  accounts,
  trades,
  theme,
  onNavigate,
  onSelectAccount,
  onSelectTrade,
  onToggleTheme,
  onRefresh,
  onToggleSidebar,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    for (const item of navItems) {
      if (!q || item.label.toLowerCase().includes(q) || item.key.toLowerCase().includes(q)) {
        list.push({
          id: `nav-${item.key}`,
          group: 'Navigation',
          label: item.label,
          subtitle: 'Aller à la vue',
          icon: item.icon,
          onSelect: () => {
            onNavigate(item.key);
            onClose();
          },
        });
      }
    }

    const quickActions: PaletteEntry[] = [
      {
        id: 'act-theme',
        group: 'Actions rapides',
        label: theme === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre',
        subtitle: 'Apparence globale',
        icon: theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />,
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act-refresh',
        group: 'Actions rapides',
        label: 'Actualiser les données en direct',
        subtitle: 'Synchroniser comptes et positions',
        icon: <RefreshCw className="w-4 h-4" />,
        onSelect: () => {
          onRefresh();
          onClose();
        },
      },
      {
        id: 'act-sidebar',
        group: 'Actions rapides',
        label: 'Basculer la barre latérale',
        subtitle: 'Réduire ou déplier la navigation',
        icon: <ArrowRight className="w-4 h-4" />,
        onSelect: () => {
          onToggleSidebar();
          onClose();
        },
      },
    ];

    for (const act of quickActions) {
      if (!q || act.label.toLowerCase().includes(q) || (act.subtitle || '').toLowerCase().includes(q)) {
        list.push(act);
      }
    }

    for (const acc of accounts) {
      const hay = `${acc.label} ${acc.login} ${acc.server} ${acc.role}`.toLowerCase();
      if (!q || hay.includes(q)) {
        list.push({
          id: `acc-${acc.id}`,
          group: 'Comptes MT5',
          label: acc.label,
          subtitle: `${acc.role === 'master' ? 'Maître' : 'Client'} · ${acc.login} · ${acc.server}`,
          meta: acc.balance_synced ? formatMoney(acc.equity, acc.currency) : 'Attente EA',
          metaTone: 'neutral',
          icon: acc.role === 'master' ? <Cpu className="w-4 h-4" /> : <Users className="w-4 h-4" />,
          onSelect: () => {
            onSelectAccount(acc);
            onClose();
          },
        });
      }
    }

    const recentTrades = trades.slice(0, q ? 25 : 6);
    for (const tr of recentTrades) {
      const hay = `${tr.symbol} ${tr.order_type} ${tr.account_label} ${tr.account_login} ${tr.ticket}`.toLowerCase();
      if (!q || hay.includes(q)) {
        list.push({
          id: `tr-${tr.id}`,
          group: 'Trades récents',
          label: `${tr.symbol} ${tr.order_type}`,
          subtitle: `${tr.account_label} · ${tr.lot.toFixed(2)} lot · #${tr.ticket || tr.id}`,
          meta: formatSignedMoney(tr.profit),
          metaTone: tr.profit > 0 ? 'positive' : tr.profit < 0 ? 'negative' : 'neutral',
          icon: <TrendingUp className="w-4 h-4" />,
          onSelect: () => {
            onSelectTrade(tr);
            onClose();
          },
        });
      }
    }

    return list.slice(0, 24);
  }, [
    query,
    navItems,
    accounts,
    trades,
    theme,
    onNavigate,
    onSelectAccount,
    onSelectTrade,
    onToggleTheme,
    onRefresh,
    onToggleSidebar,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (entries.length > 0 ? (prev + 1) % entries.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          entries.length > 0 ? (prev - 1 + entries.length) % entries.length : 0
        );
      } else if (e.key === 'Enter' && entries[activeIndex]) {
        e.preventDefault();
        entries[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, entries, activeIndex, onClose]);

  const grouped = useMemo(() => {
    const map = new Map<PaletteEntry['group'], Array<{ entry: PaletteEntry; idx: number }>>();
    entries.forEach((entry, idx) => {
      const bucket = map.get(entry.group) || [];
      bucket.push({ entry, idx });
      map.set(entry.group, bucket);
    });
    return Array.from(map.entries());
  }, [entries]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmd-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4"
          onClick={onClose}
        >
          <motion.div
            key="cmd-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Palette de commande rapide"
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher une vue, un compte MT5, un trade ou une action..."
                className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer la recherche"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[380px] overflow-y-auto p-2 space-y-3">
              {grouped.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Aucun résultat pour « {query} ».
                </div>
              ) : (
                grouped.map(([groupName, items]) => (
                  <div key={groupName}>
                    <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {groupName}
                    </div>
                    <div className="space-y-0.5">
                      {items.map(({ entry, idx }) => {
                        const isSelected = idx === activeIndex;
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={entry.onSelect}
                            className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors ${
                              isSelected
                                ? 'bg-blue-600/10 dark:bg-blue-500/15 text-slate-900 dark:text-slate-50'
                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`shrink-0 ${
                                  isSelected
                                    ? 'text-blue-600 dark:text-blue-400'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {entry.icon}
                              </span>
                              <span className="min-w-0">
                                <span className="block text-xs font-medium truncate">
                                  {entry.label}
                                </span>
                                {entry.subtitle && (
                                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {entry.subtitle}
                                  </span>
                                )}
                              </span>
                            </span>
                            {entry.meta && (
                              <span
                                className={`font-mono text-xs tabular-nums whitespace-nowrap shrink-0 ${
                                  entry.metaTone === 'positive'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                    : entry.metaTone === 'negative'
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {entry.meta}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/70 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>↑ ↓ naviguer · Entrée ouvrir · Échap fermer</span>
              <span className="font-mono">Ctrl+K</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
