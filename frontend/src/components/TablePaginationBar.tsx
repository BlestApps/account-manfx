import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface TablePaginationBarProps {
  page: number;
  limit: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}

export const TablePaginationBar: React.FC<TablePaginationBarProps> = ({
  page,
  limit,
  totalItems,
  onPageChange,
  itemLabel = 'éléments',
}) => {
  const safeLimit = Math.max(1, limit);
  const totalPages = Math.max(1, Math.ceil(totalItems / safeLimit));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const startIndex = totalItems === 0 ? 0 : (currentPage - 1) * safeLimit + 1;
  const endIndex = totalItems === 0 ? 0 : Math.min(currentPage * safeLimit, totalItems);

  return (
    <div className="px-4 py-3 border-t border-slate-800/80 bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
      <div className="text-[11px] font-mono tabular-nums text-slate-400">
        {totalItems === 0 ? (
          <span>Aucun résultat (0 {itemLabel})</span>
        ) : (
          <span>
            Affichage <span className="text-slate-200 font-semibold">{startIndex}–{endIndex}</span> sur{' '}
            <span className="text-slate-200 font-semibold">{totalItems}</span> {itemLabel}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage <= 1 || totalItems === 0}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none text-xs font-medium text-slate-200 transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Précédent</span>
        </button>

        <span className="px-2.5 py-1 text-[11px] font-mono tabular-nums text-slate-300 bg-slate-900/80 border border-slate-800/80 rounded-lg">
          Page {currentPage} / {totalPages}
        </span>

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage >= totalPages || totalItems === 0}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none text-xs font-medium text-slate-200 transition-colors"
        >
          <span>Suivant</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
