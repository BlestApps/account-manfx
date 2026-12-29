import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Coins,
  CreditCard,
  Edit3,
  Eye,
  Pause,
  Play,
  Plus,
  Search,
  Sliders,
  Smartphone,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { api, formatDateTime } from '../lib/api';
import {
  PAYMENT_METHOD_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  type PaymentMethod,
  type PaymentMethodType,
  type PaymentStatus,
  type SubscriberDirectoryItem,
  type SubscriptionProfile,
  type SubscriptionStatus,
  type TelegramSignalFormat,
} from '../types';

interface SuperAdminSaaSViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  telegramFormats?: TelegramSignalFormat[];
  onRefreshFormats?: () => void;
}

type SaaSSubTab = 'subscribers' | 'profiles' | 'payment_methods' | 'formats';

export const SuperAdminSaaSView: React.FC<SuperAdminSaaSViewProps> = ({
  onNotify,
  telegramFormats = [],
  onRefreshFormats,
}) => {
  const [subTab, setSubTab] = useState<SaaSSubTab>('subscribers');
  const [subscribers, setSubscribers] = useState<SubscriberDirectoryItem[]>([]);
  const [profiles, setProfiles] = useState<SubscriptionProfile[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [formatQuery, setFormatQuery] = useState('');
  const [deletingFormatId, setDeletingFormatId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters for subscribers
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'ACTIVE' | 'BLOCKED'>('ALL');

  // Proof Image Lightbox Modal
  const [proofTarget, setProofTarget] = useState<SubscriberDirectoryItem | null>(null);
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);

  const closeProofModal = () => {
    setProofTarget(null);
    setProofUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setProofError(null);
  };

  useEffect(() => {
    return () => {
      if (proofUrl) URL.revokeObjectURL(proofUrl);
    };
  }, [proofUrl]);

  const handleOpenProofModal = async (item: SubscriberDirectoryItem) => {
    setProofTarget(item);
    setProofLoading(true);
    setProofError(null);
    setProofUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    try {
      const url = await api.fetchProtectedImageUrl(`/api/payment-proofs/${item.subscription.id}`);
      setProofUrl(url);
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'Impossible de charger la capture.');
    } finally {
      setProofLoading(false);
    }
  };

  // Subscriber Create / Customize Modal
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSubscriber, setEditingSubscriber] = useState<SubscriberDirectoryItem | null>(null);
  const [sMatricule, setSMatricule] = useState('');
  const [sName, setSName] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sPassword, setSPassword] = useState('');
  const [sProfileId, setSProfileId] = useState<string>('');
  const [sProfileName, setSProfileName] = useState('Personnalisé');
  const [sMaxMasters, setSMaxMasters] = useState('1');
  const [sMaxClients, setSMaxClients] = useState('5');
  const [sDurationDays, setSDurationDays] = useState('30');
  const [sAmount, setSAmount] = useState('99');
  const [sCurrency, setSCurrency] = useState('USD');
  const [sPaymentPhone, setSPaymentPhone] = useState('');
  const [sPaymentRef, setSPaymentRef] = useState('');
  const [sPaymentStatus, setSPaymentStatus] = useState<PaymentStatus>('pending');
  const [sSubStatus, setSSubStatus] = useState<SubscriptionStatus>('pending_payment');
  const [sExpiresAt, setSExpiresAt] = useState('');
  const [sNotes, setSNotes] = useState('');
  const [sActive, setSActive] = useState(true);
  const [savingSubscriber, setSavingSubscriber] = useState(false);

  // Profile Modal
  const [profModalOpen, setProfModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<SubscriptionProfile | null>(null);
  const [pName, setPName] = useState('');
  const [pDescription, setPDescription] = useState('');
  const [pMaxMasters, setPMaxMasters] = useState('1');
  const [pMaxClients, setPMaxClients] = useState('10');
  const [pDurationDays, setPDurationDays] = useState('30');
  const [pPrice, setPPrice] = useState('99');
  const [pCurrency, setPCurrency] = useState('USD');
  const [pSortOrder, setPSortOrder] = useState('1');
  const [pActive, setPActive] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  // Payment Method Modal (Mobile Money / Crypto)
  const [methodModalOpen, setMethodModalOpen] = useState(false);
  const [editingMethod, setEditingMethod] = useState<PaymentMethod | null>(null);
  const [mType, setMType] = useState<PaymentMethodType>('mobile_money');
  const [mProvider, setMProvider] = useState('');
  const [mNetwork, setMNetwork] = useState('');
  const [mNumber, setMNumber] = useState('');
  const [mHolder, setMHolder] = useState('');
  const [mInstructions, setMInstructions] = useState('');
  const [mSortOrder, setMSortOrder] = useState('1');
  const [mActive, setMActive] = useState(true);
  const [savingMethod, setSavingMethod] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [subRes, profRes, pmRes] = await Promise.all([
        api.request<{ subscribers: SubscriberDirectoryItem[] }>('/api/admin/subscribers'),
        api.request<{ profiles: SubscriptionProfile[] }>('/api/admin/profiles'),
        api.request<{ paymentMethods: PaymentMethod[] }>('/api/admin/payment-methods'),
      ]);
      setSubscribers(subRes.subscribers || []);
      setProfiles(profRes.profiles || []);
      setPaymentMethods(pmRes.paymentMethods || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur chargement données SaaS.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const kpis = useMemo(() => {
    const total = subscribers.length;
    const pending = subscribers.filter((s) => s.subscription.payment_status === 'pending').length;
    const active = subscribers.filter((s) => s.subscription.subscription_status === 'active').length;
    const blocked = subscribers.filter(
      (s) =>
        s.subscription.subscription_status === 'expired' ||
        s.subscription.subscription_status === 'suspended'
    ).length;
    return { total, pending, active, blocked };
  }, [subscribers]);

  const filteredSubscribers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subscribers.filter((item) => {
      const { user, subscription } = item;
      if (statusFilter === 'PENDING' && subscription.payment_status !== 'pending') return false;
      if (statusFilter === 'ACTIVE' && subscription.subscription_status !== 'active') return false;
      if (
        statusFilter === 'BLOCKED' &&
        !['expired', 'suspended'].includes(subscription.subscription_status)
      ) {
        return false;
      }
      if (q) {
        const hay = [
          subscription.matricule,
          user.name,
          user.email,
          user.phone,
          subscription.payment_method,
          subscription.payment_reference,
          subscription.payment_phone,
          subscription.profile_name,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [subscribers, searchQuery, statusFilter]);

  const filteredFormats = useMemo(() => {
    const q = formatQuery.trim().toLowerCase();
    if (!q) return telegramFormats;
    return telegramFormats.filter((fmt) =>
      `${fmt.sample_symbol} ${fmt.sample_action} ${fmt.created_by_name || ''} ${fmt.template_preview} ${fmt.sample_raw}`
        .toLowerCase()
        .includes(q)
    );
  }, [telegramFormats, formatQuery]);

  const handleDeleteFormat = async (fmt: TelegramSignalFormat) => {
    setDeletingFormatId(fmt.id);
    try {
      await api.request(`/api/telegram/formats/${fmt.id}`, { method: 'DELETE' });
      onNotify(`Format global #${fmt.id} (${fmt.sample_symbol || 'modèle'}) supprimé.`, 'success');
      onRefreshFormats?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression format.', 'error');
    } finally {
      setDeletingFormatId(null);
    }
  };

  const openCreateSubscriber = () => {
    setEditingSubscriber(null);
    const defaultProf = profiles[0] || null;
    setSMatricule('');
    setSName('');
    setSEmail('');
    setSPhone('');
    setSPassword('');
    setSProfileId(defaultProf ? String(defaultProf.id) : '');
    setSProfileName(defaultProf ? defaultProf.name : 'Personnalisé');
    setSMaxMasters(defaultProf ? String(defaultProf.max_master_accounts) : '1');
    setSMaxClients(defaultProf ? String(defaultProf.max_client_accounts) : '5');
    setSDurationDays(defaultProf ? String(defaultProf.duration_days) : '30');
    setSAmount(defaultProf ? String(defaultProf.price) : '99');
    setSCurrency(defaultProf ? defaultProf.currency : 'USD');
    setSPaymentPhone('');
    setSPaymentRef('');
    setSPaymentStatus('pending');
    setSSubStatus('pending_payment');
    setSExpiresAt('');
    setSNotes('');
    setSActive(true);
    setSubModalOpen(true);
  };

  const openEditSubscriber = (item: SubscriberDirectoryItem) => {
    const { user, subscription } = item;
    setEditingSubscriber(item);
    setSMatricule(subscription.matricule);
    setSName(user.name);
    setSEmail(user.email);
    setSPhone(user.phone);
    setSPassword('');
    setSProfileId(subscription.profile_id ? String(subscription.profile_id) : '');
    setSProfileName(subscription.profile_name);
    setSMaxMasters(String(subscription.max_master_accounts));
    setSMaxClients(String(subscription.max_client_accounts));
    setSDurationDays(String(subscription.duration_days));
    setSAmount(String(subscription.amount));
    setSCurrency(subscription.currency);
    setSPaymentPhone(subscription.payment_phone);
    setSPaymentRef(subscription.payment_reference);
    setSPaymentStatus(subscription.payment_status);
    setSSubStatus(subscription.subscription_status);
    setSExpiresAt(subscription.expires_at || '');
    setSNotes(subscription.notes || '');
    setSActive(user.active);
    setSubModalOpen(true);
  };

  const handleSaveSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSubscriber(true);
    try {
      const payload = {
        matricule: sMatricule.trim() || undefined,
        name: sName,
        email: sEmail,
        phone: sPhone,
        profile_id: sProfileId ? Number(sProfileId) : null,
        profile_name: sProfileName,
        max_master_accounts: Number(sMaxMasters),
        max_client_accounts: Number(sMaxClients),
        duration_days: Number(sDurationDays),
        amount: Number(sAmount),
        currency: sCurrency,
        payment_phone: sPaymentPhone,
        payment_reference: sPaymentRef,
        payment_status: sPaymentStatus,
        subscription_status: sSubStatus,
        expires_at: sExpiresAt.trim() || null,
        notes: sNotes,
        active: sActive,
      };

      if (editingSubscriber) {
        await api.request(`/api/admin/subscribers/${editingSubscriber.user.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify(`Abonnement de ${sName} (${sMatricule}) mis à jour.`, 'success');
      } else {
        await api.request('/api/admin/subscribers', {
          method: 'POST',
          body: JSON.stringify({ ...payload, password: sPassword }),
        });
        onNotify(`Abonné Trader Maître ${sName} créé.`, 'success');
      }
      setSubModalOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur enregistrement abonné.', 'error');
    } finally {
      setSavingSubscriber(false);
    }
  };

  const handleValidateAction = async (
    item: SubscriberDirectoryItem,
    action: 'approve' | 'reject' | 'suspend' | 'reactivate'
  ) => {
    try {
      await api.request(`/api/admin/subscribers/${item.user.id}/validate-payment`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const labels: Record<typeof action, string> = {
        approve: `Paiement validé et espace activé pour ${item.subscription.matricule}.`,
        reject: `Paiement rejeté pour ${item.subscription.matricule}.`,
        suspend: `Abonnement suspendu pour ${item.subscription.matricule}.`,
        reactivate: `Abonnement réactivé pour ${item.subscription.matricule}.`,
      };
      onNotify(labels[action], 'success');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur validation.', 'error');
    }
  };

  const handleDeleteSubscriber = async (item: SubscriberDirectoryItem) => {
    try {
      await api.request(`/api/admin/subscribers/${item.user.id}`, { method: 'DELETE' });
      onNotify(`Abonné ${item.user.name} (${item.subscription.matricule}) supprimé.`, 'success');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression.', 'error');
    }
  };

  const openCreateProfile = () => {
    setEditingProfile(null);
    setPName('');
    setPDescription('');
    setPMaxMasters('1');
    setPMaxClients('10');
    setPDurationDays('30');
    setPPrice('99');
    setPCurrency('USD');
    setPSortOrder(String(profiles.length + 1));
    setPActive(true);
    setProfModalOpen(true);
  };

  const openEditProfile = (prof: SubscriptionProfile) => {
    setEditingProfile(prof);
    setPName(prof.name);
    setPDescription(prof.description);
    setPMaxMasters(String(prof.max_master_accounts));
    setPMaxClients(String(prof.max_client_accounts));
    setPDurationDays(String(prof.duration_days));
    setPPrice(String(prof.price));
    setPCurrency(prof.currency);
    setPSortOrder(String(prof.sort_order));
    setPActive(prof.active);
    setProfModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const payload = {
        name: pName,
        description: pDescription,
        max_master_accounts: Number(pMaxMasters),
        max_client_accounts: Number(pMaxClients),
        duration_days: Number(pDurationDays),
        price: Number(pPrice),
        currency: pCurrency,
        sort_order: Number(pSortOrder),
        active: pActive,
      };
      if (editingProfile) {
        await api.request(`/api/admin/profiles/${editingProfile.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify(`Profil « ${pName} » mis à jour.`, 'success');
      } else {
        await api.request('/api/admin/profiles', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify(`Profil « ${pName} » ajouté au site public.`, 'success');
      }
      setProfModalOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur profil.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleProfileActive = async (prof: SubscriptionProfile) => {
    try {
      await api.request(`/api/admin/profiles/${prof.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !prof.active }),
      });
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur.', 'error');
    }
  };

  const handleDeleteProfile = async (prof: SubscriptionProfile) => {
    try {
      await api.request(`/api/admin/profiles/${prof.id}`, { method: 'DELETE' });
      onNotify(`Profil « ${prof.name} » supprimé.`, 'success');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression profil.', 'error');
    }
  };

  const openCreateMethod = () => {
    setEditingMethod(null);
    setMType('mobile_money');
    setMProvider('');
    setMNetwork('');
    setMNumber('');
    setMHolder('');
    setMInstructions('');
    setMSortOrder(String(paymentMethods.length + 1));
    setMActive(true);
    setMethodModalOpen(true);
  };

  const openEditMethod = (pm: PaymentMethod) => {
    setEditingMethod(pm);
    setMType(pm.type);
    setMProvider(pm.provider_name);
    setMNetwork(pm.network_or_chain);
    setMNumber(pm.account_number);
    setMHolder(pm.account_holder);
    setMInstructions(pm.instructions);
    setMSortOrder(String(pm.sort_order));
    setMActive(pm.active);
    setMethodModalOpen(true);
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMethod(true);
    try {
      const payload = {
        type: mType,
        provider_name: mProvider,
        network_or_chain: mNetwork,
        account_number: mNumber,
        account_holder: mHolder,
        instructions: mInstructions,
        sort_order: Number(mSortOrder) || 0,
        active: mActive,
      };
      if (editingMethod) {
        await api.request(`/api/admin/payment-methods/${editingMethod.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify(`Méthode « ${mProvider} » mise à jour.`, 'success');
      } else {
        await api.request('/api/admin/payment-methods', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify(`Méthode « ${mProvider} » ajoutée au site public.`, 'success');
      }
      setMethodModalOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur méthode de paiement.', 'error');
    } finally {
      setSavingMethod(false);
    }
  };

  const handleToggleMethodActive = async (pm: PaymentMethod) => {
    try {
      await api.request(`/api/admin/payment-methods/${pm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !pm.active }),
      });
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur.', 'error');
    }
  };

  const handleDeleteMethod = async (pm: PaymentMethod) => {
    try {
      await api.request(`/api/admin/payment-methods/${pm.id}`, { method: 'DELETE' });
      onNotify(`Méthode « ${pm.provider_name} » supprimée.`, 'success');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur suppression méthode.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('subscribers')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'subscribers'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Abonnés & Paiements
          </button>
          <button
            type="button"
            onClick={() => setSubTab('profiles')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'profiles'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Profils d’abonnement
          </button>
          <button
            type="button"
            onClick={() => setSubTab('payment_methods')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'payment_methods'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            Méthodes de paiement
          </button>
          <button
            type="button"
            onClick={() => setSubTab('formats')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'formats'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Formats IA Appris ({telegramFormats.length})
          </button>
        </div>
      </div>

      {/* TAB 1: SUBSCRIBERS & PAYMENT VALIDATION */}
      {subTab === 'subscribers' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Total Abonnés</div>
              <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums mt-1">
                {kpis.total}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Comptes Trader Maître inscrits
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Paiements à valider</div>
              <div className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums mt-1">
                {kpis.pending}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Références Mobile Money en attente
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Abonnements actifs</div>
              <div className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                {kpis.active}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Espaces débloqués & opérationnels
              </div>
            </div>
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Expirés / Suspendus</div>
              <div className="font-mono text-2xl font-bold text-red-600 dark:text-red-400 tabular-nums mt-1">
                {kpis.blocked}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Accès trading & Bridge bloqués
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Gestion des Abonnés & Validation Mobile Money
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Contrôlez chaque référence de paiement, le numéro expéditeur et personnalisez librement les quotas Maître / Sous-comptes par abonné.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateSubscriber}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Créer un Abonné
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher matricule, nom, mail, tél., référence..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['ALL', 'Tous'],
                    ['PENDING', 'À valider'],
                    ['ACTIVE', 'Actifs'],
                    ['BLOCKED', 'Expirés / Suspendus'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStatusFilter(k)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      statusFilter === k
                        ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Chargement du registre des abonnés...
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pr-3">Matricule & Trader Maître</th>
                      <th className="py-2.5 pr-3">Contact (Mail / Tél.)</th>
                      <th className="py-2.5 pr-3">Profil & Quotas</th>
                      <th className="py-2.5 pr-3">Paiement (Méthode / Réf. / Capture)</th>
                      <th className="py-2.5 pr-3">Paiement & Validation</th>
                      <th className="py-2.5 pr-3">Durée & État Abonnement</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    {filteredSubscribers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-500">
                          Aucun abonné correspondant à ces critères.
                        </td>
                      </tr>
                    ) : (
                      filteredSubscribers.map((item) => {
                        const { user, subscription: sub, usage } = item;
                        return (
                          <tr key={user.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 align-top">
                            <td className="py-3 pr-3">
                              <div className="font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                                {sub.matricule}
                              </div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                                {user.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Trader Maître
                              </div>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="font-mono text-slate-800 dark:text-slate-200">
                                {user.email}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                {user.phone || '—'}
                              </div>
                            </td>
                            <td className="py-3 pr-3 whitespace-nowrap">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {sub.profile_name}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                Maîtres : {usage.master_count} / {sub.max_master_accounts}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                Clients : {usage.client_count} / {sub.max_client_accounts}
                              </div>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                {sub.amount} {sub.currency} ·{' '}
                                <span className="font-sans font-medium text-slate-600 dark:text-slate-300">
                                  {sub.payment_method || 'Mobile Money'}
                                </span>
                              </div>
                              <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                                Réf : {sub.payment_reference || '—'}
                              </div>
                              {sub.payment_phone && (
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  {sub.payment_method_type === 'crypto' ? 'Wallet' : 'De'} : {sub.payment_phone}
                                </div>
                              )}
                              {sub.has_payment_proof && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenProofModal(item)}
                                  className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-blue-200 dark:border-blue-900/60 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                                >
                                  <Eye className="w-3 h-3" />
                                  Voir capture
                                </button>
                              )}
                            </td>
                            <td className="py-3 pr-3">
                              <div
                                className={`font-semibold ${
                                  sub.payment_status === 'paid'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : sub.payment_status === 'rejected'
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {PAYMENT_STATUS_LABELS[sub.payment_status]}
                              </div>
                              {sub.validated_at && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                                  {sub.validated_by_name || 'Admin'} · {formatDateTime(sub.validated_at)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 pr-3 whitespace-nowrap">
                              <div
                                className={`font-semibold ${
                                  sub.subscription_status === 'active'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : sub.subscription_status === 'pending_payment'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {SUBSCRIPTION_STATUS_LABELS[sub.subscription_status]}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                Durée : {sub.duration_days} j
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {sub.expires_at ? `Exp : ${formatDateTime(sub.expires_at)}` : 'Non activé'}
                              </div>
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {(sub.payment_status !== 'paid' || sub.subscription_status !== 'active') && (
                                  <button
                                    type="button"
                                    onClick={() => handleValidateAction(item, 'approve')}
                                    title="Valider le paiement et activer l’abonnement"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-emerald-600 hover:bg-emerald-700 text-white"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    Valider
                                  </button>
                                )}
                                {sub.payment_status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => handleValidateAction(item, 'reject')}
                                    title="Rejeter la référence de paiement"
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    Rejeter
                                  </button>
                                )}
                                {sub.subscription_status === 'active' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleValidateAction(item, 'suspend')}
                                    title="Suspendre l’abonné"
                                    className="p-1.5 rounded-md border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                  >
                                    <Pause className="w-3.5 h-3.5" />
                                  </button>
                                ) : sub.payment_status === 'paid' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleValidateAction(item, 'reactivate')}
                                    title="Réactiver l’abonné"
                                    className="p-1.5 rounded-md border border-emerald-200 dark:border-emerald-900/60 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => openEditSubscriber(item)}
                                  title="Personnaliser quotas et infos"
                                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSubscriber(item)}
                                  title="Supprimer l’abonné"
                                  className="p-1.5 rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* TAB 2: SUBSCRIPTION PROFILES (SHOWN ON PUBLIC SITE) */}
      {subTab === 'profiles' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Profils d’Abonnement du Site Public
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Les profils actifs ci-dessous sont proposés aux visiteurs lors de l’inscription. Chaque abonnement reste personnalisable individuellement après création.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouveau Profil
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Ordre</th>
                  <th className="py-2.5 pr-3">Profil</th>
                  <th className="py-2.5 pr-3 text-right">Comptes Maître</th>
                  <th className="py-2.5 pr-3 text-right">Sous-Comptes</th>
                  <th className="py-2.5 pr-3 text-right">Durée</th>
                  <th className="py-2.5 pr-3 text-right">Tarif</th>
                  <th className="py-2.5 pr-3">Visibilité Site</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {profiles.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Aucun profil configuré. Créez votre premier profil d’abonnement.
                    </td>
                  </tr>
                ) : (
                  profiles.map((prof) => (
                    <tr key={prof.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 pr-3 font-mono text-slate-500 tabular-nums">
                        {prof.sort_order}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {prof.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md">
                          {prof.description || '—'}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums">
                        {prof.max_master_accounts}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums">
                        {prof.max_client_accounts}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums">
                        {prof.duration_days} jours
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-semibold tabular-nums">
                        {prof.price} {prof.currency}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={() => handleToggleProfileActive(prof)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md border ${
                            prof.active
                              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {prof.active ? 'Visible sur le site' : 'Masqué'}
                        </button>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditProfile(prof)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProfile(prof)}
                            className="p-1.5 rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PAYMENT METHODS CRUD (MOBILE MONEY & CRYPTO) */}
      {subTab === 'payment_methods' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Méthodes de Paiement (Mobile Money & Crypto)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configurez vos comptes de réception Mobile Money (Orange Money, Airtel Money, MVola…) et Crypto (USDT, BTC…). Les méthodes actives apparaissent sur le site public et lors des renouvellements.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateMethod}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter une méthode
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Ordre</th>
                  <th className="py-2.5 pr-3">Type</th>
                  <th className="py-2.5 pr-3">Fournisseur & Réseau</th>
                  <th className="py-2.5 pr-3">Numéro / Adresse Wallet</th>
                  <th className="py-2.5 pr-3">Bénéficiaire</th>
                  <th className="py-2.5 pr-3">Visibilité Site</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {paymentMethods.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Aucune méthode de paiement configurée. Ajoutez Orange Money, Airtel Money ou une adresse Crypto.
                    </td>
                  </tr>
                ) : (
                  paymentMethods.map((pm) => (
                    <tr key={pm.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 pr-3 font-mono text-slate-500 tabular-nums">
                        {pm.sort_order}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          {pm.type === 'crypto' ? (
                            <Coins className="w-3.5 h-3.5 text-amber-500" />
                          ) : (
                            <Smartphone className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          )}
                          {PAYMENT_METHOD_TYPE_LABELS[pm.type]}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {pm.provider_name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {pm.network_or_chain || '—'}
                        </div>
                      </td>
                      <td className="py-3 pr-3 font-mono text-blue-600 dark:text-blue-400 break-all max-w-[260px]">
                        {pm.account_number}
                      </td>
                      <td className="py-3 pr-3 text-slate-700 dark:text-slate-300">
                        <div>{pm.account_holder || '—'}</div>
                        {pm.instructions && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs truncate">
                            {pm.instructions}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={() => handleToggleMethodActive(pm)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md border ${
                            pm.active
                              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {pm.active ? 'Visible sur le site' : 'Masqué'}
                        </button>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditMethod(pm)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMethod(pm)}
                            className="p-1.5 rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: GLOBAL LEARNED TELEGRAM FORMATS */}
      {subTab === 'formats' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Formats de Signaux Telegram Appris Globaux ({filteredFormats.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Tous les formats appris via Gemini AI par n’importe quel compte Maître sont centralisés ici et mutualisés globalement pour éviter tout doublon ou réanalyse.
              </p>
            </div>
            <div className="relative min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={formatQuery}
                onChange={(e) => setFormatQuery(e.target.value)}
                placeholder="Filtrer par symbole, créateur ou modèle..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">ID & Caractéristiques</th>
                  <th className="py-2.5 pr-3">Créateur</th>
                  <th className="py-2.5 pr-3">Modèle Structurel Enregistré</th>
                  <th className="py-2.5 pr-3">Exemple d’origine</th>
                  <th className="py-2.5 pr-3 text-right">Réutilisations</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredFormats.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      Aucun format global appris enregistré pour le moment.
                    </td>
                  </tr>
                ) : (
                  filteredFormats.map((fmt) => (
                    <tr key={fmt.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 align-top">
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          #{fmt.id} · {fmt.sample_symbol || '—'}{' '}
                          <span
                            className={
                              fmt.sample_action === 'BUY'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : fmt.sample_action === 'SELL'
                                  ? 'text-red-600 dark:text-red-400'
                                  : ''
                            }
                          >
                            {fmt.sample_action}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {fmt.has_zone ? 'Zone d’entrée (3 ordres)' : 'Entrée simple'} · {fmt.tp_count} TP(s)
                        </div>
                        <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                          Sig: {fmt.signature.slice(0, 12)}
                        </div>
                      </td>

                      <td className="py-3 pr-3 whitespace-nowrap text-[11px] text-slate-700 dark:text-slate-300">
                        {fmt.created_by_name || 'Plateforme'}
                      </td>

                      <td className="py-3 pr-3 max-w-[320px]">
                        <pre className="whitespace-pre-wrap font-mono text-[11px] text-blue-700 dark:text-blue-300 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg p-2">
                          {fmt.template_preview}
                        </pre>
                      </td>

                      <td className="py-3 pr-3 max-w-[280px]">
                        <pre className="whitespace-pre-wrap font-sans text-[11px] text-slate-600 dark:text-slate-300 line-clamp-5">
                          {fmt.sample_raw}
                        </pre>
                      </td>

                      <td className="py-3 pr-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {fmt.use_count} fois
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {fmt.last_used_at ? formatDateTime(fmt.last_used_at) : formatDateTime(fmt.created_at)}
                        </div>
                      </td>

                      <td className="py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={deletingFormatId === fmt.id}
                          onClick={() => handleDeleteFormat(fmt)}
                          title="Supprimer ce format global"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Supprimer
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBSCRIBER CREATE / CUSTOMIZE MODAL */}
      {subModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveSubscriber}
            className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {editingSubscriber
                    ? `Personnaliser l’abonné : ${editingSubscriber.subscription.matricule}`
                    : 'Créer manuellement un abonné Trader Maître'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configuration 100% manuelle du matricule, des quotas Maître / Sous-comptes, de la durée et du paiement.
                </p>
              </div>
              <button type="button" onClick={() => setSubModalOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Matricule {editingSubscriber ? '*' : '(auto si vide)'}
                </label>
                <input
                  type="text"
                  required={Boolean(editingSubscriber)}
                  value={sMatricule}
                  onChange={(e) => setSMatricule(e.target.value)}
                  placeholder="AM-26-0001"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom complet *
                </label>
                <input
                  type="text"
                  required
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Téléphone *
                </label>
                <input
                  type="tel"
                  value={sPhone}
                  onChange={(e) => setSPhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  E-mail *
                </label>
                <input
                  type="email"
                  required
                  value={sEmail}
                  onChange={(e) => setSEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              {!editingSubscriber ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Mot de passe initial (min. 8 car.) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={sPassword}
                    onChange={(e) => setSPassword(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date d’expiration (YYYY-MM-DD HH:MM:SS)
                  </label>
                  <input
                    type="text"
                    value={sExpiresAt}
                    onChange={(e) => setSExpiresAt(e.target.value)}
                    placeholder="2027-01-01 00:00:00"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Profil libellé
                </label>
                <input
                  type="text"
                  value={sProfileName}
                  onChange={(e) => setSProfileName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nb. Maître
                </label>
                <input
                  type="number"
                  min={0}
                  value={sMaxMasters}
                  onChange={(e) => setSMaxMasters(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nb. Sous-comptes
                </label>
                <input
                  type="number"
                  min={0}
                  value={sMaxClients}
                  onChange={(e) => setSMaxClients(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Durée (jours)
                </label>
                <input
                  type="number"
                  min={1}
                  value={sDurationDays}
                  onChange={(e) => setSDurationDays(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Montant / Devise
                </label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={sAmount}
                    onChange={(e) => setSAmount(e.target.value)}
                    className="w-2/3 px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                  <input
                    type="text"
                    maxLength={6}
                    value={sCurrency}
                    onChange={(e) => setSCurrency(e.target.value.toUpperCase())}
                    className="w-1/3 px-1.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  N° expéditeur Mobile Money
                </label>
                <input
                  type="text"
                  value={sPaymentPhone}
                  onChange={(e) => setSPaymentPhone(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Référence paiement
                </label>
                <input
                  type="text"
                  value={sPaymentRef}
                  onChange={(e) => setSPaymentRef(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  État de paiement
                </label>
                <select
                  value={sPaymentStatus}
                  onChange={(e) => setSPaymentStatus(e.target.value as PaymentStatus)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="pending">En attente</option>
                  <option value="paid">Payé & Validé</option>
                  <option value="rejected">Rejeté</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  État d’abonnement
                </label>
                <select
                  value={sSubStatus}
                  onChange={(e) => setSSubStatus(e.target.value as SubscriptionStatus)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="pending_payment">En attente paiement</option>
                  <option value="active">Actif</option>
                  <option value="expired">Expiré</option>
                  <option value="suspended">Suspendu</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Notes internes / Motif visible par l’abonné
              </label>
              <input
                type="text"
                value={sNotes}
                onChange={(e) => setSNotes(e.target.value)}
                placeholder="Ex. Référence vérifiée sur relevé MVola"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sActive}
                  onChange={(e) => setSActive(e.target.checked)}
                />
                <span>Compte utilisateur actif (autoriser la connexion)</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingSubscriber}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                >
                  {savingSubscriber ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* PROFILE CREATE / EDIT MODAL */}
      {profModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editingProfile ? `Modifier le profil : ${editingProfile.name}` : 'Nouveau Profil d’Abonnement'}
              </h3>
              <button type="button" onClick={() => setProfModalOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom du profil *
                </label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Ex. Trader Maître Pro"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ordre affichage
                </label>
                <input
                  type="number"
                  value={pSortOrder}
                  onChange={(e) => setPSortOrder(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description affichée sur le site
              </label>
              <textarea
                rows={2}
                value={pDescription}
                onChange={(e) => setPDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nb. Maître
                </label>
                <input
                  type="number"
                  min={0}
                  value={pMaxMasters}
                  onChange={(e) => setPMaxMasters(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nb. Sous-comptes
                </label>
                <input
                  type="number"
                  min={0}
                  value={pMaxClients}
                  onChange={(e) => setPMaxClients(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Durée (jours)
                </label>
                <input
                  type="number"
                  min={1}
                  value={pDurationDays}
                  onChange={(e) => setPDurationDays(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tarif & Devise
                </label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    className="w-2/3 px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                  <input
                    type="text"
                    maxLength={6}
                    value={pCurrency}
                    onChange={(e) => setPCurrency(e.target.value.toUpperCase())}
                    className="w-1/3 px-1.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pActive}
                  onChange={(e) => setPActive(e.target.checked)}
                />
                <span>Afficher ce profil à l’inscription publique</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProfModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                >
                  {savingProfile ? 'Enregistrement...' : 'Enregistrer le profil'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* PAYMENT METHOD CREATE / EDIT MODAL */}
      {methodModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveMethod}
            className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editingMethod
                  ? `Modifier la méthode : ${editingMethod.provider_name}`
                  : 'Nouvelle Méthode de Paiement'}
              </h3>
              <button type="button" onClick={() => setMethodModalOpen(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Type *
                </label>
                <select
                  value={mType}
                  onChange={(e) => setMType(e.target.value as PaymentMethodType)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  <option value="mobile_money">Mobile Money</option>
                  <option value="crypto">Crypto</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {mType === 'crypto' ? 'Crypto / Actif *' : 'Opérateur *'}
                </label>
                <input
                  type="text"
                  required
                  value={mProvider}
                  onChange={(e) => setMProvider(e.target.value)}
                  placeholder={mType === 'crypto' ? 'Ex. USDT (Tether)' : 'Ex. Orange Money'}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {mType === 'crypto' ? 'Réseau / Chain' : 'Réseau / Pays'}
                </label>
                <input
                  type="text"
                  value={mNetwork}
                  onChange={(e) => setMNetwork(e.target.value)}
                  placeholder={mType === 'crypto' ? 'Ex. TRC20 / BEP20' : 'Ex. Orange Money'}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {mType === 'crypto' ? 'Adresse Wallet de réception *' : 'Numéro de réception Mobile Money *'}
              </label>
              <input
                type="text"
                required
                value={mNumber}
                onChange={(e) => setMNumber(e.target.value)}
                placeholder={mType === 'crypto' ? 'Ex. TQn9Y2khEsLJW1Ch...' : 'Ex. +261 32 00 000 00'}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nom du bénéficiaire / Libellé
                </label>
                <input
                  type="text"
                  value={mHolder}
                  onChange={(e) => setMHolder(e.target.value)}
                  placeholder="Account Manager SaaS"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ordre
                </label>
                <input
                  type="number"
                  value={mSortOrder}
                  onChange={(e) => setMSortOrder(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Instructions affichées au client
              </label>
              <textarea
                rows={2}
                value={mInstructions}
                onChange={(e) => setMInstructions(e.target.value)}
                placeholder="Ex. Indiquez votre référence ou joignez une capture du transfert."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mActive}
                  onChange={(e) => setMActive(e.target.checked)}
                />
                <span>Visible sur le site public</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMethodModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingMethod}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                >
                  {savingMethod ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* PAYMENT SCREENSHOT LIGHTBOX MODAL */}
      {proofTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Capture de paiement — {proofTarget.subscription.matricule} ({proofTarget.user.name})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {proofTarget.subscription.payment_method} · Réf :{' '}
                  {proofTarget.subscription.payment_reference || '—'} ·{' '}
                  {proofTarget.subscription.amount} {proofTarget.subscription.currency}
                </p>
              </div>
              <button type="button" onClick={closeProofModal}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="min-h-[240px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#0B0F17] p-3">
              {proofLoading ? (
                <span className="text-xs text-slate-500">Chargement de la capture...</span>
              ) : proofError ? (
                <span className="text-xs text-red-500">{proofError}</span>
              ) : proofUrl ? (
                <img
                  src={proofUrl}
                  alt={`Capture de paiement ${proofTarget.subscription.matricule}`}
                  className="max-h-[70vh] w-auto rounded object-contain"
                />
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2">
              {proofTarget.subscription.payment_status === 'pending' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const target = proofTarget;
                      closeProofModal();
                      handleValidateAction(target, 'reject');
                    }}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    Rejeter
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = proofTarget;
                      closeProofModal();
                      handleValidateAction(target, 'approve');
                    }}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    Valider & Activer
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={closeProofModal}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
