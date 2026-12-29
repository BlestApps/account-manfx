import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Coins,
  Copy,
  Eye,
  Image as ImageIcon,
  LogOut,
  Moon,
  Receipt,
  RefreshCw,
  Smartphone,
  Sun,
  Upload,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { api, copyToClipboard, formatDateTime, readPaymentProofFile } from '../lib/api';
import {
  PAYMENT_METHOD_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  ROLE_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  type AuthUser,
  type PaymentMethod,
  type PlatformPaymentSettings,
  type SubscriberUsage,
  type SubscriptionProfile,
  type SubscriptionRecord,
} from '../types';

interface SubscriptionGateViewProps {
  user: AuthUser;
  subscription: SubscriptionRecord | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSubscriptionUpdated: (sub: SubscriptionRecord | null, usage?: SubscriberUsage) => void;
  onLogout: () => void;
}

export const SubscriptionGateView: React.FC<SubscriptionGateViewProps> = ({
  user,
  subscription,
  theme,
  onToggleTheme,
  onSubscriptionUpdated,
  onLogout,
}) => {
  const [profiles, setProfiles] = useState<SubscriptionProfile[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PlatformPaymentSettings | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    subscription?.profile_id ? String(subscription.profile_id) : ''
  );
  const [selectedMethodId, setSelectedMethodId] = useState<string>(
    subscription?.payment_method_id ? String(subscription.payment_method_id) : ''
  );
  const [paymentPhone, setPaymentPhone] = useState(subscription?.payment_phone || '');
  const [paymentReference, setPaymentReference] = useState(subscription?.payment_reference || '');
  const [paymentProofImage, setPaymentProofImage] = useState<string | null>(null);
  const [paymentProofName, setPaymentProofName] = useState('');
  const [copiedMethodId, setCopiedMethodId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [proofModalOpen, setProofModalOpen] = useState(false);
  const [proofModalUrl, setProofModalUrl] = useState<string | null>(null);
  const [proofModalLoading, setProofModalLoading] = useState(false);
  const [proofModalError, setProofModalError] = useState<string | null>(null);

  const closeProofModal = () => {
    setProofModalOpen(false);
    setProofModalUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setProofModalError(null);
  };

  useEffect(() => {
    return () => {
      if (proofModalUrl) URL.revokeObjectURL(proofModalUrl);
    };
  }, [proofModalUrl]);

  const handleViewExistingProof = async () => {
    if (!subscription) return;
    setProofModalOpen(true);
    setProofModalLoading(true);
    setProofModalError(null);
    setProofModalUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    try {
      const url = await api.fetchProtectedImageUrl(`/api/payment-proofs/${subscription.id}`);
      setProofModalUrl(url);
    } catch (err) {
      setProofModalError(err instanceof Error ? err.message : 'Impossible de charger la capture.');
    } finally {
      setProofModalLoading(false);
    }
  };

  const fetchDetails = async () => {
    setRefreshing(true);
    try {
      const res = await api.request<{
        subscription: SubscriptionRecord | null;
        usage: SubscriberUsage;
        profiles: SubscriptionProfile[];
        paymentMethods?: PaymentMethod[];
        paymentSettings: PlatformPaymentSettings;
      }>('/api/subscription/me');
      setProfiles(res.profiles || []);
      const methods = res.paymentMethods || [];
      setPaymentMethods(methods);
      setPaymentSettings(res.paymentSettings || null);
      if (res.subscription) {
        onSubscriptionUpdated(res.subscription, res.usage);
        if (!selectedProfileId && res.subscription.profile_id) {
          setSelectedProfileId(String(res.subscription.profile_id));
        }
        if (!selectedMethodId) {
          if (res.subscription.payment_method_id) {
            setSelectedMethodId(String(res.subscription.payment_method_id));
          } else if (methods.length > 0) {
            setSelectedMethodId(String(methods[0].id));
          }
        }
      } else if (!selectedMethodId && methods.length > 0) {
        setSelectedMethodId(String(methods[0].id));
      }
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Impossible d’actualiser votre abonnement.',
        type: 'error',
      });
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, []);

  const selectedMethod =
    paymentMethods.find((m) => String(m.id) === selectedMethodId) || paymentMethods[0] || null;
  const isCryptoSelected =
    selectedMethod ? selectedMethod.type === 'crypto' : subscription?.payment_method_type === 'crypto';

  const handleCopyAccount = async (method: PaymentMethod) => {
    const ok = await copyToClipboard(method.account_number);
    if (ok) {
      setCopiedMethodId(method.id);
      window.setTimeout(() => setCopiedMethodId((curr) => (curr === method.id ? null : curr)), 2000);
    }
  };

  const handleProofFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const dataUrl = await readPaymentProofFile(file);
      setPaymentProofImage(dataUrl);
      setPaymentProofName(file.name);
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Capture invalide.', type: 'error' });
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanRef = paymentReference.trim();
    const cleanPhone = paymentPhone.trim();
    if (!paymentProofImage && cleanRef.length < 3) {
      setFeedback({
        msg: 'Veuillez renseigner une référence / TXID (min. 3 car.) ou importer une capture de paiement.',
        type: 'error',
      });
      return;
    }
    if (!isCryptoSelected && !paymentProofImage && cleanPhone.replace(/[^0-9]/g, '').length < 6) {
      setFeedback({
        msg: 'Pour Mobile Money sans capture jointe, indiquez le numéro expéditeur.',
        type: 'error',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.request<{ subscription: SubscriptionRecord; usage: SubscriberUsage }>(
        '/api/subscription/submit-payment',
        {
          method: 'POST',
          body: JSON.stringify({
            profile_id: selectedProfileId ? Number(selectedProfileId) : undefined,
            payment_method_id: selectedMethod?.id ?? undefined,
            payment_phone: cleanPhone,
            payment_reference: cleanRef,
            payment_proof_image: paymentProofImage || undefined,
          }),
        }
      );
      onSubscriptionUpdated(res.subscription, res.usage);
      setPaymentProofImage(null);
      setPaymentProofName('');
      setFeedback({
        msg: 'Justificatif transmis. Votre dossier repasse en attente de validation par le Super Admin.',
        type: 'success',
      });
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Erreur lors de la soumission.',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const isRejected = subscription?.payment_status === 'rejected';
  const isExpired = subscription?.subscription_status === 'expired';
  const isSuspended = subscription?.subscription_status === 'suspended';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="h-16 px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex items-center justify-between gap-4">
        <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap">
          Account Manager
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{theme === 'dark' ? 'Clair' : 'Sombre'}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Déconnexion</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto p-6 space-y-6">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                {isRejected || isSuspended ? (
                  <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                ) : isExpired ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                ) : (
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                )}
                <span>
                  {isRejected
                    ? 'Paiement rejeté — Action requise'
                    : isExpired
                      ? 'Abonnement expiré — Espace suspendu'
                      : isSuspended
                        ? 'Espace abonné suspendu par le Super Admin'
                        : 'Validation du paiement en cours'}
                </span>
              </div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                Accès à votre espace Trader Maître suspendu
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
                Tant que votre paiement n’est pas validé ou renouvelé par le Super Admin, l’accès à la Console Maître, aux Comptes MT5, aux Logs et au Bridge MQL5 reste bloqué.
              </p>
            </div>

            <button
              type="button"
              onClick={fetchDetails}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Actualiser le statut</span>
            </button>
          </div>

          {subscription?.notes && (
            <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
              <strong>Note du Super Admin :</strong> {subscription.notes}
            </div>
          )}

          {/* Subscriber Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Matricule abonné</div>
              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {subscription?.matricule || user.matricule}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Titulaire & Rôle</div>
              <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                {user.name} · {ROLE_LABELS[user.role]}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">E-mail & Téléphone</div>
              <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                {user.email}
              </div>
              <div className="font-mono text-slate-500 dark:text-slate-400">{user.phone || '—'}</div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Profil & Quotas</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {subscription?.profile_name || 'Personnalisé'}
              </div>
              <div className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {subscription?.max_master_accounts ?? 0} Maître · {subscription?.max_client_accounts ?? 0} Clients · {subscription?.duration_days ?? 30}j
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">État de paiement</div>
              <div
                className={`font-semibold mt-0.5 ${
                  subscription?.payment_status === 'paid'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : subscription?.payment_status === 'rejected'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {subscription ? PAYMENT_STATUS_LABELS[subscription.payment_status] : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">État d’abonnement</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {subscription ? SUBSCRIPTION_STATUS_LABELS[subscription.subscription_status] : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Paiement & Justificatif</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {subscription?.payment_method || 'Mobile Money'}
              </div>
              <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                Réf : {subscription?.payment_reference || '—'}
              </div>
              <div className="font-mono text-slate-500 dark:text-slate-400">
                {subscription?.payment_phone ? `De : ${subscription.payment_phone}` : ''}
              </div>
              {subscription?.has_payment_proof && (
                <button
                  type="button"
                  onClick={handleViewExistingProof}
                  className="mt-1.5 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-blue-200 dark:border-blue-900/60 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                >
                  <Eye className="w-3 h-3" />
                  Voir ma capture
                </button>
              )}
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Montant & Échéance</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {subscription ? `${subscription.amount} ${subscription.currency}` : '—'}
              </div>
              <div className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {subscription?.expires_at ? `Expire : ${formatDateTime(subscription.expires_at)}` : 'Non activé'}
              </div>
            </div>
          </div>
        </div>

        {/* Submit / Update Payment Proof Form */}
        <form
          onSubmit={handleSubmitPayment}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Soumettre ou corriger un justificatif de paiement
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Choisissez votre méthode (Mobile Money ou Crypto), puis envoyez votre référence / TXID ou une capture d’écran.
            </p>
          </div>

          {selectedMethod ? (
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                {selectedMethod.type === 'crypto' ? (
                  <Coins className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                )}
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {selectedMethod.provider_name}
                    {selectedMethod.network_or_chain ? ` (${selectedMethod.network_or_chain})` : ''}
                    {selectedMethod.account_holder ? ` · ${selectedMethod.account_holder}` : ''}
                  </div>
                  <div className="font-mono font-bold text-blue-600 dark:text-blue-400 break-all">
                    {selectedMethod.account_number}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopyAccount(selectedMethod)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Copy className="w-3 h-3" />
                {copiedMethodId === selectedMethod.id ? 'Copié' : 'Copier'}
              </button>
            </div>
          ) : paymentSettings ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Envoyez votre règlement via {paymentSettings.mobile_money_network} au{' '}
              {paymentSettings.mobile_money_number} ({paymentSettings.mobile_money_name}).
            </p>
          ) : null}

          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                feedback.type === 'error'
                  ? 'border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                  : 'border-emerald-300 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {feedback.msg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Profil d’abonnement
              </label>
              <select
                value={selectedProfileId}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              >
                <option value="">Conserver mon profil actuel ({subscription?.profile_name})</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.max_master_accounts}M / {p.max_client_accounts}C · {p.duration_days}j · {p.price} {p.currency})
                  </option>
                ))}
              </select>
            </div>

            {paymentMethods.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Méthode de paiement
                </label>
                <select
                  value={selectedMethod?.id ?? ''}
                  onChange={(e) => setSelectedMethodId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                >
                  {paymentMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {PAYMENT_METHOD_TYPE_LABELS[m.type]} — {m.provider_name}
                      {m.network_or_chain ? ` (${m.network_or_chain})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isCryptoSelected
                  ? 'Adresse wallet expéditeur (optionnel)'
                  : `Numéro expéditeur Mobile Money${paymentProofImage ? ' (optionnel)' : ' *'}`}
              </label>
              <div className="relative">
                {isCryptoSelected ? (
                  <Wallet className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                )}
                <input
                  type={isCryptoSelected ? 'text' : 'tel'}
                  value={paymentPhone}
                  onChange={(e) => setPaymentPhone(e.target.value)}
                  placeholder={isCryptoSelected ? 'Adresse wallet expéditeur' : 'N° qui a envoyé le paiement'}
                  className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isCryptoSelected
                  ? 'Hash TXID de transaction (ou capture ci-dessous)'
                  : 'Référence Mobile Money (ou capture ci-dessous)'}
              </label>
              <div className="relative">
                <Receipt className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder={isCryptoSelected ? 'TXID Crypto' : 'Référence exacte'}
                  className="w-full pl-8 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Capture d’écran de la transaction (PNG, JPG, WEBP · max 5 Mo)
            </label>
            {!paymentProofImage ? (
              <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 cursor-pointer text-xs text-slate-600 dark:text-slate-300 transition-colors">
                <Upload className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Importer une capture d’écran du paiement</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleProofFileChange}
                  className="hidden"
                />
              </label>
            ) : (
              <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={paymentProofImage}
                    alt="Aperçu capture"
                    className="w-12 h-12 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 truncate">
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{paymentProofName || 'Capture sélectionnée'}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentProofImage(null);
                    setPaymentProofName('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 shrink-0"
                >
                  <X className="w-3 h-3" />
                  Retirer
                </button>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
            >
              {submitting ? 'Envoi...' : 'Transmettre le justificatif pour validation'}
            </button>
          </div>
        </form>
      </main>

      {proofModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Capture de paiement soumise
              </h3>
              <button type="button" onClick={closeProofModal}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="min-h-[220px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#0B0F17] p-3">
              {proofModalLoading ? (
                <span className="text-xs text-slate-500">Chargement de la capture...</span>
              ) : proofModalError ? (
                <span className="text-xs text-red-500">{proofModalError}</span>
              ) : proofModalUrl ? (
                <img
                  src={proofModalUrl}
                  alt="Justificatif de paiement"
                  className="max-h-[70vh] w-auto rounded object-contain"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
