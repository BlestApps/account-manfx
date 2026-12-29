import React, { useEffect, useState } from 'react';
import { Shield, Trash2, UserPlus } from 'lucide-react';
import { api, formatDateTime } from '../lib/api';
import type { UserRole } from '../shared/lotCalculator';
import { ROLE_LABELS, type AuthUser } from '../types';

interface UsersRbacViewProps {
  currentUser: AuthUser;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const UsersRbacView: React.FC<UsersRbacViewProps> = ({ currentUser, onNotify }) => {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('operator');
  const [submitting, setSubmitting] = useState(false);

  const fetchUsers = () => {
    setLoading(true);
    api
      .request<{ users: AuthUser[] }>('/api/users')
      .then((res) => setUsers(res.users))
      .catch((err) => onNotify(err.message, 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.request('/api/users', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      });
      setName('');
      setEmail('');
      setPassword('');
      onNotify('Nouvel utilisateur RBAC créé.', 'success');
      fetchUsers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur création.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateUser = async (target: AuthUser, patch: Partial<{ role: UserRole; active: boolean }>) => {
    try {
      await api.request(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotify(`Permissions mises à jour pour ${target.name}.`, 'success');
      fetchUsers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur mise à jour.', 'error');
    }
  };

  const handleDeleteUser = async (target: AuthUser) => {
    try {
      await api.request(`/api/users/${target.id}`, { method: 'DELETE' });
      onNotify(`Utilisateur ${target.name} supprimé.`, 'success');
      fetchUsers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Utilisateurs & Niveaux de Droits (RBAC)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Contrôle d’accès multi-utilisateurs pour les opérations de trading Maître, la supervision Bridge et la gestion des comptes MT5
            </p>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-500">Chargement des utilisateurs...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3">Utilisateur</th>
                    <th className="py-2.5 pr-3">Rôle RBAC</th>
                    <th className="py-2.5 pr-3">Statut</th>
                    <th className="py-2.5 pr-3">Créé le</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {u.name} {u.id === currentUser.id && '(Vous)'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 pr-3">
                        {isSuperAdmin && u.id !== currentUser.id ? (
                          <select
                            value={u.role}
                            onChange={(e) => handleUpdateUser(u, { role: e.target.value as UserRole })}
                            className="px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                          >
                            <option value="super_admin">Super Admin</option>
                            <option value="master_trader">Trader Maître</option>
                            <option value="operator">Opérateur</option>
                            <option value="viewer">Lecteur</option>
                          </select>
                        ) : (
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {ROLE_LABELS[u.role]}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`font-medium ${
                            u.active
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {u.active ? 'Actif' : 'Suspendu'}
                        </span>
                      </td>
                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatDateTime(u.created_at)}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {isSuperAdmin && u.id !== currentUser.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u, { active: !u.active })}
                              className="px-2.5 py-1 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {u.active ? 'Suspendre' : 'Réactiver'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              className="p-1.5 rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="xl:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-3">
            <UserPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ajouter un Utilisateur
            </h3>
          </div>

          {!isSuperAdmin ? (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Seul un Super Admin peut créer ou modifier des comptes utilisateurs.
            </p>
          ) : (
            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom complet
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  E-mail
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mot de passe (min. 8 caractères)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Niveau de droits
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="master_trader">Trader Maître — Signaux & Exécution MAM</option>
                  <option value="operator">Opérateur — Copy Toggle, Bridge & Erreurs</option>
                  <option value="super_admin">Super Admin — Accès complet & RBAC</option>
                  <option value="viewer">Lecteur — Consultation seule</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2 px-4 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
              >
                {submitting ? 'Création...' : 'Créer le compte utilisateur'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* RBAC Permissions Matrix */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Matrice des Permissions RBAC
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4">Capacité / Module</th>
                <th className="py-2 px-3">Super Admin</th>
                <th className="py-2 px-3">Trader Maître</th>
                <th className="py-2 px-3">Opérateur</th>
                <th className="py-2 px-3">Lecteur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {[
                ['Exécuter / modifier / clôturer les ordres Maître & Clients', 'Oui', 'Oui', 'Non', 'Non'],
                ['Activer / mettre en pause le copy trading par client', 'Oui', 'Oui', 'Oui', 'Non'],
                ['Ajouter / configurer des comptes MT5 & Bridge EA', 'Oui', 'Oui', 'Oui', 'Non'],
                ['Résoudre les erreurs terminaux & tester le Heartbeat', 'Oui', 'Oui', 'Oui', 'Non'],
                ['Gérer les utilisateurs RBAC & purger les logs', 'Oui', 'Non', 'Non', 'Non'],
              ].map(([cap, sa, mt, op, vw]) => (
                <tr key={cap}>
                  <td className="py-2 pr-4 font-medium text-slate-800 dark:text-slate-200">{cap}</td>
                  {[sa, mt, op, vw].map((val, idx) => (
                    <td
                      key={idx}
                      className={`py-2 px-3 font-medium ${
                        val.startsWith('Oui')
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-600'
                      }`}
                    >
                      {val}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
