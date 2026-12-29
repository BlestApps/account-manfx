import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, copyToClipboard, formatDateTime } from '../lib/api';
import {
  AGENT_SKILL_CATEGORY_LABELS,
  AGENT_SKILL_STATUS_LABELS,
  type AgentSkillPayload,
  type AgentSkillTask,
  type AgentSkillTaskCategory,
  type AgentSkillTaskStatus,
} from '../types';

interface AgentSkillViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const ALL_CATEGORIES: AgentSkillTaskCategory[] = [
  'mt5_bridge',
  'protection',
  'security',
  'interface',
  'architecture',
];

const ALL_STATUSES: AgentSkillTaskStatus[] = ['done', 'in_progress', 'planned'];

export function AgentSkillView({ onNotify }: AgentSkillViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<AgentSkillPayload | null>(null);
  const [subTab, setSubTab] = useState<'tasks' | 'document'>('tasks');

  // Filtering
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AgentSkillTaskStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AgentSkillTaskCategory>('all');

  // Document editing
  const [docDraft, setDocDraft] = useState('');
  const [docSaving, setDocSaving] = useState(false);

  // Task create / edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<AgentSkillTask | null>(null);
  const [taskVersion, setTaskVersion] = useState('3.60');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState<AgentSkillTaskCategory>('architecture');
  const [taskStatus, setTaskStatus] = useState<AgentSkillTaskStatus>('done');
  const [taskImpact, setTaskImpact] = useState('');
  const [taskSummary, setTaskSummary] = useState('');
  const [taskSaving, setTaskSaving] = useState(false);

  const loadSkill = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.request<AgentSkillPayload>('/api/admin/agent-skill');
      setPayload(data);
      setDocDraft(data.document);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors du chargement de l’Agent Skill.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadSkill();
  }, [loadSkill]);

  const tasks = payload?.tasks || [];

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.version.toLowerCase().includes(q) ||
        t.impact_area.toLowerCase().includes(q)
      );
    });
  }, [tasks, search, statusFilter, categoryFilter]);

  const stats = useMemo(() => {
    const done = tasks.filter((t) => t.status === 'done').length;
    const inProgress = tasks.filter((t) => t.status === 'in_progress').length;
    const planned = tasks.filter((t) => t.status === 'planned').length;
    const latestVersion = tasks[0]?.version || '3.60';
    return { total: tasks.length, done, inProgress, planned, latestVersion };
  }, [tasks]);

  const openCreateModal = () => {
    setEditingTask(null);
    setTaskVersion(stats.latestVersion);
    setTaskTitle('');
    setTaskCategory('architecture');
    setTaskStatus('done');
    setTaskImpact('');
    setTaskSummary('');
    setModalOpen(true);
  };

  const openEditModal = (task: AgentSkillTask) => {
    setEditingTask(task);
    setTaskVersion(task.version);
    setTaskTitle(task.title);
    setTaskCategory(task.category);
    setTaskStatus(task.status);
    setTaskImpact(task.impact_area);
    setTaskSummary(task.summary);
    setModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = taskTitle.trim();
    const summary = taskSummary.trim();
    if (!title) {
      onNotify('Le titre de la tâche est obligatoire.', 'error');
      return;
    }
    if (!summary) {
      onNotify('Le résumé de la tâche est obligatoire.', 'error');
      return;
    }

    setTaskSaving(true);
    try {
      if (editingTask) {
        const res = await api.request<{
          task: AgentSkillTask;
          document: string;
          updated_at: string;
        }>(`/api/admin/agent-skill/tasks/${editingTask.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            version: taskVersion.trim() || editingTask.version,
            title,
            category: taskCategory,
            status: taskStatus,
            impact_area: taskImpact.trim(),
            summary,
          }),
        });
        setPayload((prev) =>
          prev
            ? {
                ...prev,
                document: res.document,
                updated_at: res.updated_at,
                tasks: prev.tasks.map((t) => (t.id === res.task.id ? res.task : t)),
              }
            : prev
        );
        setDocDraft(res.document);
        onNotify('Tâche mise à jour et SKILL.md synchronisé.', 'success');
      } else {
        const res = await api.request<{
          task: AgentSkillTask;
          document: string;
          updated_at: string;
        }>('/api/admin/agent-skill/tasks', {
          method: 'POST',
          body: JSON.stringify({
            version: taskVersion.trim() || '3.60',
            title,
            category: taskCategory,
            status: taskStatus,
            impact_area: taskImpact.trim(),
            summary,
          }),
        });
        setPayload((prev) =>
          prev
            ? {
                ...prev,
                document: res.document,
                updated_at: res.updated_at,
                tasks: [res.task, ...prev.tasks],
              }
            : prev
        );
        setDocDraft(res.document);
        onNotify('Tâche ajoutée et SKILL.md synchronisé.', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de la tâche.',
        'error'
      );
    } finally {
      setTaskSaving(false);
    }
  };

  const handleDeleteTask = async (task: AgentSkillTask) => {
    try {
      const res = await api.request<{ ok: boolean; document: string; updated_at: string }>(
        `/api/admin/agent-skill/tasks/${task.id}`,
        { method: 'DELETE' }
      );
      setPayload((prev) =>
        prev
          ? {
              ...prev,
              document: res.document,
              updated_at: res.updated_at,
              tasks: prev.tasks.filter((t) => t.id !== task.id),
            }
          : prev
      );
      setDocDraft(res.document);
      onNotify('Tâche supprimée et SKILL.md synchronisé.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erreur lors de la suppression.',
        'error'
      );
    }
  };

  const handleSaveDocument = async () => {
    if (!docDraft.trim()) {
      onNotify('Le contenu SKILL.md ne peut pas être vide.', 'error');
      return;
    }
    setDocSaving(true);
    try {
      const res = await api.request<{ ok: boolean; document: string; updated_at: string }>(
        '/api/admin/agent-skill/document',
        {
          method: 'PUT',
          body: JSON.stringify({ document: docDraft }),
        }
      );
      setPayload((prev) =>
        prev ? { ...prev, document: res.document, updated_at: res.updated_at } : prev
      );
      onNotify('Fichier SKILL.md sauvegardé.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du document.',
        'error'
      );
    } finally {
      setDocSaving(false);
    }
  };

  const handleDownloadSkill = () => {
    const content = docDraft || payload?.document || '';
    if (!content) {
      onNotify('Aucun contenu SKILL.md à télécharger.', 'error');
      return;
    }
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SKILL.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('Fichier SKILL.md téléchargé.', 'success');
  };

  const handleCopyDocument = async () => {
    const content = docDraft || payload?.document || '';
    if (!content) return;
    await copyToClipboard(content);
    onNotify('Contenu SKILL.md copié dans le presse-papiers.', 'success');
  };

  const statusColorClass = (status: AgentSkillTaskStatus) => {
    if (status === 'done') return 'text-emerald-700 dark:text-emerald-400';
    if (status === 'in_progress') return 'text-amber-700 dark:text-amber-400';
    return 'text-slate-600 dark:text-slate-400';
  };

  const docDirty = payload !== null && docDraft !== payload.document;

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Accès Super Admin</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{payload?.skill_path || 'skills/account-manager-mam/SKILL.md'}</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Agent Skill &amp; Suivi d’Évolution IA
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            <span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">{stats.done}</strong> terminée(s)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">{stats.inProgress}</strong> en cours
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">{stats.planned}</strong> planifiée(s)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Version courante <strong className="font-mono text-slate-900 dark:text-slate-100">v{stats.latestVersion}</strong>
            </span>
            {payload?.updated_at && (
              <>
                <span aria-hidden="true">·</span>
                <span>Synchronisé le {formatDateTime(payload.updated_at)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadSkill()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
          <button
            type="button"
            onClick={handleDownloadSkill}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Télécharger SKILL.md
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter une tâche
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setSubTab('tasks')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'tasks'
                ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Évolution des tâches ({stats.total})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('document')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'document'
                ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Document SKILL.md{docDirty ? ' •' : ''}
          </button>
        </div>

        {subTab === 'tasks' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher une tâche..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 w-56"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | AgentSkillTaskCategory)
              }
              aria-label="Filtrer par catégorie"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
            >
              <option value="all">Toutes catégories</option>
              {ALL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {AGENT_SKILL_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
              {(['all', ...ALL_STATUSES] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {st === 'all' ? 'Toutes' : AGENT_SKILL_STATUS_LABELS[st]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Error state */}
      {error && !loading && (
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-xl p-4 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadSkill()}
            className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 font-medium whitespace-nowrap"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="p-4 flex items-center justify-between gap-4 animate-pulse">
              <div className="space-y-2 flex-1">
                <div className="h-3.5 w-64 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-3 w-full max-w-xl bg-slate-100 dark:bg-slate-800/60 rounded" />
              </div>
              <div className="h-7 w-20 bg-slate-100 dark:bg-slate-800 rounded" />
            </div>
          ))}
        </div>
      )}

      {/* Tasks Timeline / Table */}
      {!loading && !error && subTab === 'tasks' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredTasks.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Aucune tâche ne correspond aux filtres sélectionnés.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ajustez la recherche ou enregistrez une nouvelle évolution dans l’Agent Skill.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter une tâche
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredTasks.map((task) => (
                <div
                  key={task.id}
                  className="p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors flex flex-col md:flex-row md:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        v{task.version}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTime(task.completed_at)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{AGENT_SKILL_CATEGORY_LABELS[task.category]}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`inline-flex items-center gap-1 font-medium ${statusColorClass(task.status)}`}>
                        {task.status === 'done' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        {AGENT_SKILL_STATUS_LABELS[task.status]}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {task.title}
                    </h3>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-4xl">
                      {task.summary}
                    </p>

                    {(task.impact_area || task.created_by) && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                        {task.impact_area && <span>Périmètre : {task.impact_area}</span>}
                        {task.impact_area && task.created_by && <span aria-hidden="true">·</span>}
                        {task.created_by && <span>Par {task.created_by}</span>}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(task)}
                      title="Modifier la tâche"
                      aria-label={`Modifier ${task.title}`}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTask(task)}
                      title="Supprimer la tâche"
                      aria-label={`Supprimer ${task.title}`}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SKILL.md Document Editor */}
      {!loading && !error && subTab === 'document' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Édition directe du fichier <span className="font-mono text-slate-900 dark:text-slate-100">skills/account-manager-mam/SKILL.md</span>. Conservez les marqueurs d’évolution pour la synchronisation automatique.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyDocument()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Copier
              </button>
              <button
                type="button"
                onClick={() => void handleSaveDocument()}
                disabled={docSaving || !docDirty}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {docSaving ? 'Sauvegarde...' : 'Enregistrer SKILL.md'}
              </button>
            </div>
          </div>

          <textarea
            value={docDraft}
            onChange={(e) => setDocDraft(e.target.value)}
            rows={24}
            spellCheck={false}
            aria-label="Contenu Markdown du fichier SKILL.md"
            className="w-full p-4 font-mono text-xs leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>
      )}

      {/* Task Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingTask ? 'Modifier la tâche Agent Skill' : 'Ajouter une tâche réalisée'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fermer"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Version
                  </label>
                  <input
                    type="text"
                    value={taskVersion}
                    onChange={(e) => setTaskVersion(e.target.value)}
                    placeholder="3.60"
                    maxLength={24}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Catégorie
                  </label>
                  <select
                    value={taskCategory}
                    onChange={(e) => setTaskCategory(e.target.value as AgentSkillTaskCategory)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    {ALL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {AGENT_SKILL_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Statut
                  </label>
                  <select
                    value={taskStatus}
                    onChange={(e) => setTaskStatus(e.target.value as AgentSkillTaskStatus)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    {ALL_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {AGENT_SKILL_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Titre de la tâche
                </label>
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  maxLength={160}
                  required
                  placeholder="Ex. Masquer la durée d’abonnement sur l’EA client"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Périmètre impacté
                </label>
                <input
                  type="text"
                  value={taskImpact}
                  onChange={(e) => setTaskImpact(e.target.value)}
                  maxLength={120}
                  placeholder="Ex. EA MQL5 Client · API Bridge"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Résumé technique / fonctionnel
                </label>
                <textarea
                  value={taskSummary}
                  onChange={(e) => setTaskSummary(e.target.value)}
                  rows={4}
                  maxLength={2000}
                  required
                  placeholder="Décrivez brièvement ce qui a été réalisé et vérifié."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={taskSaving}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                >
                  {taskSaving ? 'Enregistrement...' : editingTask ? 'Mettre à jour' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
