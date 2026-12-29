import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Coins,
  Copy,
  Image as ImageIcon,
  Lock,
  Mail,
  Moon,
  Phone,
  Receipt,
  ShieldCheck,
  Smartphone,
  Sun,
  Upload,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { api, copyToClipboard, readPaymentProofFile } from '../lib/api';
import heroTradingDeskImg from '../assets/images/hero_trading_desk_1796230672464.jpg';
import {
  PAYMENT_METHOD_TYPE_LABELS,
  type AuthUser,
  type PaymentMethod,
  type PlatformPaymentSettings,
  type SubscriberUsage,
  type SubscriptionProfile,
  type SubscriptionRecord,
} from '../types';

interface PublicSiteViewProps {
  needsBootstrap: boolean;
  requiresPasscode: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: (
    token: string,
    user: AuthUser,
    subscription: SubscriptionRecord | null,
    usage?: SubscriberUsage
  ) => void;
}

export const PublicSiteView: React.FC<PublicSiteViewProps> = ({
  needsBootstrap,
  requiresPasscode,
  theme,
  onToggleTheme,
  onAuthenticated,
}) => {
  // Bootstrap Super Admin state
  const [bootName, setBootName] = useState('Super Administrateur');
  const [bootEmail, setBootEmail] = useState('');
  const [bootPhone, setBootPhone] = useState('');
  const [bootPassword, setBootPassword] = useState('');
  const [bootPasscode, setBootPasscode] = useState('');
  const [seedDemo, setSeedDemo] = useState(true);
  const [bootLoading, setBootLoading] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  // Public SaaS data
  const [profiles, setProfiles] = useState<SubscriptionProfile[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PlatformPaymentSettings>({
    mobile_money_network: 'Mobile Money',
    mobile_money_number: 'Chargement...',
    mobile_money_name: 'Account Manager',
    payment_instructions: '',
  });
  const [loadingSite, setLoadingSite] = useState(true);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [copiedMethodId, setCopiedMethodId] = useState<number | null>(null);

  // Auth / Registration switch
  const [authPanel, setAuthPanel] = useState<'register' | 'login'>('register');

  // Registration state (Trader Maître + Payment Method + Ref or Screenshot)
  const [selectedProfileId, setSelectedProfileId] = useState<number | null>(null);
  const [selectedMethodId, setSelectedMethodId] = useState<number | null>(null);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentProofImage, setPaymentProofImage] = useState<string | null>(null);
  const [paymentProofName, setPaymentProofName] = useState('');
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    if (needsBootstrap) return;
    setLoadingSite(true);
    api
      .request<{
        profiles: SubscriptionProfile[];
        paymentMethods?: PaymentMethod[];
        paymentSettings: PlatformPaymentSettings;
      }>('/api/public/site-data')
      .then((res) => {
        setProfiles(res.profiles || []);
        const methods = res.paymentMethods || [];
        setPaymentMethods(methods);
        if (res.paymentSettings) setPaymentSettings(res.paymentSettings);
        if (res.profiles?.length > 0) {
          setSelectedProfileId((prev) =>
            prev && res.profiles.some((p) => p.id === prev) ? prev : res.profiles[0].id
          );
        }
        if (methods.length > 0) {
          setSelectedMethodId((prev) =>
            prev && methods.some((m) => m.id === prev) ? prev : methods[0].id
          );
        }
      })
      .catch(() => {
        // Ignore silent fetch error; form handles validation
      })
      .finally(() => setLoadingSite(false));
  }, [needsBootstrap]);

  const selectedProfile = profiles.find((p) => p.id === selectedProfileId) || profiles[0] || null;
  const selectedMethod =
    paymentMethods.find((m) => m.id === selectedMethodId) || paymentMethods[0] || null;
  const isCryptoSelected = selectedMethod?.type === 'crypto';

  const scrollToAuth = (mode: 'register' | 'login', profileId?: number) => {
    setAuthPanel(mode);
    if (profileId) setSelectedProfileId(profileId);
    const el = document.getElementById('espace-acces');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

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
    setRegError(null);
    try {
      const dataUrl = await readPaymentProofFile(file);
      setPaymentProofImage(dataUrl);
      setPaymentProofName(file.name);
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Capture invalide.');
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setBootError(null);
    setBootLoading(true);
    try {
      const res = await api.request<{
        token: string;
        user: AuthUser;
        subscription: SubscriptionRecord | null;
        usage?: SubscriberUsage;
      }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          name: bootName,
          email: bootEmail,
          phone: bootPhone,
          password: bootPassword,
          passcode: bootPasscode,
          seedDemo,
        }),
      });
      onAuthenticated(res.token, res.user, res.subscription, res.usage);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Erreur d’initialisation.');
    } finally {
      setBootLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    if (!selectedProfile) {
      setRegError('Aucun profil d’abonnement actif n’est disponible pour le moment.');
      return;
    }
    const cleanRef = paymentReference.trim();
    const cleanPayPhone = paymentPhone.trim();
    if (!paymentProofImage && cleanRef.length < 3) {
      setRegError(
        'Veuillez renseigner votre référence / TXID de transaction (min. 3 car.) ou importer une capture de paiement.'
      );
      return;
    }
    if (!isCryptoSelected && !paymentProofImage && cleanPayPhone.replace(/[^0-9]/g, '').length < 6) {
      setRegError(
        'Pour Mobile Money sans capture jointe, indiquez le numéro expéditeur qui a envoyé le règlement.'
      );
      return;
    }

    setRegLoading(true);
    try {
      const res = await api.request<{
        token: string;
        user: AuthUser;
        subscription: SubscriptionRecord;
        usage?: SubscriberUsage;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: regName,
          email: regEmail,
          phone: regPhone,
          password: regPassword,
          profile_id: selectedProfile.id,
          payment_method_id: selectedMethod?.id ?? null,
          payment_phone: cleanPayPhone,
          payment_reference: cleanRef,
          payment_proof_image: paymentProofImage || undefined,
        }),
      });
      onAuthenticated(res.token, res.user, res.subscription, res.usage);
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Erreur lors de l’inscription.');
    } finally {
      setRegLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await api.request<{
        token: string;
        user: AuthUser;
        subscription: SubscriptionRecord | null;
        usage?: SubscriberUsage;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
        }),
      });
      onAuthenticated(res.token, res.user, res.subscription, res.usage);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Identifiants invalides.');
    } finally {
      setLoginLoading(false);
    }
  };

  if (needsBootstrap) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col">
        <header className="flex items-center justify-between gap-8 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
            Account Manager
          </span>
          <div className="hidden md:flex items-center gap-6 text-sm text-slate-500 dark:text-slate-400">
            <span className="whitespace-nowrap shrink-0">Initialisation Super Admin</span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="btn-press inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{theme === 'dark' ? 'Clair' : 'Sombre'}</span>
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8">
            <div className="mb-6">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400 mb-2">
                <ShieldCheck className="w-4 h-4" />
                <span>Première configuration de la plateforme SaaS</span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                Créer le compte Super Admin
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Configurez l’administrateur principal qui gèrera les profils d’abonnement, les coordonnées Mobile Money et la validation des Traders Maîtres.
              </p>
            </div>

            {bootError && (
              <div className="mb-5 p-3 rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">
                {bootError}
              </div>
            )}

            <form onSubmit={handleBootstrap} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nom complet
                </label>
                <input
                  type="text"
                  required
                  value={bootName}
                  onChange={(e) => setBootName(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Adresse e-mail
                </label>
                <input
                  type="email"
                  required
                  value={bootEmail}
                  onChange={(e) => setBootEmail(e.target.value)}
                  placeholder="admin@domaine.com"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Téléphone administrateur (optionnel)
                </label>
                <input
                  type="tel"
                  value={bootPhone}
                  onChange={(e) => setBootPhone(e.target.value)}
                  placeholder="+261 34 00 000 00"
                  className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Mot de passe (min. 8 caractères)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={bootPassword}
                  onChange={(e) => setBootPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>

              {requiresPasscode && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Code d’initialisation serveur
                  </label>
                  <input
                    type="password"
                    required
                    value={bootPasscode}
                    onChange={(e) => setBootPasscode(e.target.value)}
                    placeholder="ADMIN_BOOTSTRAP_PASSCODE"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              )}

              <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={seedDemo}
                  onChange={(e) => setSeedDemo(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
                />
                <span className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Charger l’environnement de démonstration MT5 dans l’espace Super Admin
                </span>
              </label>

              <button
                type="submit"
                disabled={bootLoading}
                className="btn-press w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors"
              >
                {bootLoading ? 'Initialisation...' : 'Initialiser la plateforme SaaS'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            Account Manager
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#fonctionnalites"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Fonctionnalités
            </a>
            <a
              href="#profils"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Profils
            </a>
            <a
              href="#paiement"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Paiements
            </a>
            <button
              type="button"
              onClick={() => scrollToAuth('login')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Connexion
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
              aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="btn-press inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => scrollToAuth('register')}
              className="btn-press px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              S’inscrire
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-[1200px] mx-auto px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                  Plateforme Multi-Compte MetaTrader 5 · Espace Trader Maître Isolé
                </p>
                <h1
                  className="font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.12]"
                  style={{ fontSize: 'clamp(2.15rem, 3.8vw, 3.25rem)', textWrap: 'balance' }}
                >
                  Pilotez vos comptes Maître et répliquez chaque ordre sur vos sous-comptes MT5
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                  Centralisez l’exécution Multi-TP, le calcul proportionnel des lots, le suivi des soldes par Expert Advisor MQL5 et les journaux d’erreurs terminaux dans un espace personnel dédié à chaque Trader Maître abonné.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => scrollToAuth('register')}
                  className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap"
                >
                  <span>Choisir un profil et s’inscrire</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToAuth('login')}
                  className="btn-press px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline-offset-4 hover:underline whitespace-nowrap"
                >
                  Déjà abonné ? Se connecter
                </button>
              </div>

              <div className="grid grid-cols-3 gap-6 pt-6 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    TP1 – TP3
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                    3 modes d’exécution Multi-TP
                  </div>
                </div>
                <div>
                  <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    100% Isolé
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Espace & Bridge par abonné
                  </div>
                </div>
                <div>
                  <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    MQL5 / PC
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Serveur Local PC & VPS direct
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
                {!heroImgFailed ? (
                  <img
                    src={heroTradingDeskImg}
                    alt="Poste de pilotage multi-écrans pour gestion de comptes MetaTrader 5"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[280px] p-8 flex flex-col justify-end bg-gradient-to-br from-slate-900 via-[#0F172A] to-blue-950/60 text-slate-200">
                    <div className="font-display text-xl font-semibold">
                      Infrastructure d’exécution Multi-Compte MT5
                    </div>
                    <p className="text-sm text-slate-400 mt-2">
                      Synchronisation temps réel entre terminaux Maître, sous-comptes Clients et console web.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section id="fonctionnalites" className="border-t border-slate-200 dark:border-slate-800">
          <div className="max-w-[1200px] mx-auto px-6 py-12 space-y-8">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                Un espace complet pour chaque Trader Maître
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Chaque abonnement validé ouvre l’accès aux cinq modules opérationnels du moteur MAM MetaTrader 5, dimensionnés selon le profil sélectionné.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                {
                  title: '01. Tableau de bord temps réel',
                  desc: 'Suivi agrégé du solde, de l’equity, de la part MAM de chaque sous-compte et des positions ouvertes ou en attente.',
                },
                {
                  title: '02. Console Maître Multi-TP',
                  desc: 'Envoi d’ordres BUY, SELL et ordres différés avec choix entre lot divisé, lot complet ou clôture partielle EA sur TP1, TP2 et TP3.',
                },
                {
                  title: '03. Comptes MT5 & Erreurs',
                  desc: 'Allocation proportionnelle au capital, gestion du facteur de risque par client et journalisation instantanée des alertes terminaux.',
                },
                {
                  title: '04. Bridge MQL5 (Local & VPS)',
                  desc: 'Générateur EA .mq5 prêt à compiler avec prise en charge du serveur Local PC et d’un déploiement Hébergeur / VPS.',
                },
              ].map((cap) => (
                <div
                  key={cap.title}
                  className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2"
                >
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {cap.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {cap.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Dynamic Subscription Profiles */}
        <section id="profils" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1420]">
          <div className="max-w-[1200px] mx-auto px-6 py-12 space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                  Profils d’abonnement disponibles
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  Sélectionnez le profil adapté à votre volume de comptes Maître et de sous-comptes clients avant d’envoyer votre référence de paiement ou une capture.
                </p>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Rôle attribué : Trader Maître · Quotas ajustables sur demande par le Super Admin
              </span>
            </div>

            {loadingSite ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Chargement des profils d’abonnement...
              </div>
            ) : profiles.length === 0 ? (
              <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] text-sm text-slate-600 dark:text-slate-400">
                Aucun profil d’abonnement public n’est encore activé par le Super Admin.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {profiles.map((prof) => {
                  const isSelected = selectedProfile?.id === prof.id;
                  return (
                    <div
                      key={prof.id}
                      className={`rounded-xl border p-6 flex flex-col justify-between transition-colors ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#111827]'
                      }`}
                    >
                      <div className="space-y-4">
                        <div>
                          <div className="text-xs font-medium text-blue-600 dark:text-blue-400">
                            Profil Trader Maître
                          </div>
                          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 mt-1">
                            {prof.name}
                          </h3>
                          {prof.description && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                              {prof.description}
                            </p>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                          <span className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                            {prof.price.toLocaleString('fr-FR')} {prof.currency}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 ml-1.5 font-mono tabular-nums">
                            / {prof.duration_days} jours
                          </span>
                        </div>

                        <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                          <li className="flex items-center gap-2">
                            <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span>
                              Jusqu’à <strong className="font-mono tabular-nums">{prof.max_master_accounts}</strong> compte(s) Maître MT5
                            </span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span>
                              Jusqu’à <strong className="font-mono tabular-nums">{prof.max_client_accounts}</strong> sous-compte(s) Client MT5
                            </span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span>
                              Durée d’accès : <strong className="font-mono tabular-nums">{prof.duration_days} jours</strong>
                            </span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span>Console Maître, Logs & Bridge MQL5 inclus</span>
                          </li>
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => scrollToAuth('register', prof.id)}
                        className={`mt-6 w-full py-2.5 px-4 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                          isSelected
                            ? 'bg-blue-600 hover:bg-blue-700 text-white'
                            : 'border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isSelected ? 'Profil sélectionné — S’inscrire' : 'Choisir ce profil'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Payment Methods Instructions + Registration / Login */}
        <section id="espace-acces" className="border-t border-slate-200 dark:border-slate-800">
          <div className="max-w-[1200px] mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Multi-Method Payment Info (Mobile Money + Crypto) */}
            <div id="paiement" className="lg:col-span-5 space-y-5">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                  Moyens de paiement & Activation
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  Réglez par Mobile Money ou Crypto sur l’un des comptes officiels ci-dessous, puis renseignez votre référence / TXID ou importez une capture d’écran de la transaction.
                </p>
              </div>

              {paymentMethods.length > 0 ? (
                <div className="space-y-3">
                  {paymentMethods.map((method) => {
                    const isActiveMethod = selectedMethod?.id === method.id;
                    return (
                      <div
                        key={method.id}
                        className={`rounded-xl border p-4 space-y-2.5 text-xs transition-colors ${
                          isActiveMethod
                            ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/20'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2">
                            {method.type === 'crypto' ? (
                              <Coins className="w-4 h-4 text-amber-500 shrink-0" />
                            ) : (
                              <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            )}
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {method.provider_name}
                                {method.network_or_chain ? ` · ${method.network_or_chain}` : ''}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {PAYMENT_METHOD_TYPE_LABELS[method.type]}
                                {method.account_holder ? ` · ${method.account_holder}` : ''}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMethodId(method.id);
                              setAuthPanel('register');
                            }}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                              isActiveMethod
                                ? 'bg-blue-600 text-white'
                                : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {isActiveMethod ? 'Sélectionné' : 'Utiliser'}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                          <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 break-all">
                            {method.account_number}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyAccount(method)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                          >
                            <Copy className="w-3 h-3" />
                            {copiedMethodId === method.id ? 'Copié' : 'Copier'}
                          </button>
                        </div>

                        {method.instructions && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                            {method.instructions}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <span className="text-slate-500 dark:text-slate-400">Réseau Mobile Money</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 text-right">
                      {paymentSettings.mobile_money_network}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <span className="text-slate-500 dark:text-slate-400">Numéro de réception</span>
                    <span className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                      {paymentSettings.mobile_money_number}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Titulaire</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {paymentSettings.mobile_money_name}
                    </span>
                  </div>
                </div>
              )}

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Étapes après votre inscription
                </div>
                <p>1. Un matricule unique (ex. AM-26-0001) vous est attribué avec le rôle Trader Maître.</p>
                <p>2. Le Super Admin vérifie votre référence / TXID ou la capture d’écran de votre paiement.</p>
                <p>3. Dès validation, vos 5 modules (Tableau de bord, Console Maître, Comptes MT5, Logs et Bridge MQL5) sont débloqués.</p>
              </div>
            </div>

            {/* Right: Registration / Login Card */}
            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 w-fit">
                <button
                  type="button"
                  onClick={() => setAuthPanel('register')}
                  className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    authPanel === 'register'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Inscription Trader Maître
                </button>
                <button
                  type="button"
                  onClick={() => setAuthPanel('login')}
                  className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    authPanel === 'login'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Connexion
                </button>
              </div>

              {authPanel === 'register' ? (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                      Créer un compte abonné (Trader Maître)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Choisissez votre profil, votre méthode de paiement et joignez une référence ou une capture d’écran.
                    </p>
                  </div>

                  {regError && (
                    <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                      {regError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Profil d’abonnement choisi *
                    </label>
                    <select
                      required
                      value={selectedProfile?.id ?? ''}
                      onChange={(e) => setSelectedProfileId(Number(e.target.value))}
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                    >
                      {profiles.length === 0 ? (
                        <option value="">Aucun profil actif</option>
                      ) : (
                        profiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {p.max_master_accounts} Maître / {p.max_client_accounts} Clients · {p.duration_days}j · {p.price} {p.currency}
                          </option>
                        ))
                      )}
                    </select>
                    {selectedProfile && (
                      <div className="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        Quotas : {selectedProfile.max_master_accounts} Maître · {selectedProfile.max_client_accounts} Sous-comptes · Durée {selectedProfile.duration_days} jours · Montant : {selectedProfile.price} {selectedProfile.currency}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nom complet *
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          placeholder="Ex. Marc Rakoto"
                          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Téléphone personnel *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          value={regPhone}
                          onChange={(e) => setRegPhone(e.target.value)}
                          placeholder="+261 34 12 345 67"
                          className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Adresse e-mail *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="trader@domaine.com"
                          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Mot de passe (min. 8 car.) *
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Justificatif de paiement (Référence OU Capture d’écran requise)
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Au moins l’un des deux justificatifs
                      </span>
                    </div>

                    {paymentMethods.length > 0 && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Méthode de paiement utilisée *
                        </label>
                        <select
                          value={selectedMethod?.id ?? ''}
                          onChange={(e) => setSelectedMethodId(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                        >
                          {paymentMethods.map((m) => (
                            <option key={m.id} value={m.id}>
                              {PAYMENT_METHOD_TYPE_LABELS[m.type]} — {m.provider_name}
                              {m.network_or_chain ? ` (${m.network_or_chain})` : ''} · {m.account_number}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {isCryptoSelected
                            ? 'Adresse wallet expéditeur (optionnel)'
                            : `Numéro expéditeur Mobile Money${paymentProofImage ? ' (optionnel)' : ' *'}`}
                        </label>
                        <div className="relative">
                          {isCryptoSelected ? (
                            <Wallet className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          ) : (
                            <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          )}
                          <input
                            type={isCryptoSelected ? 'text' : 'tel'}
                            value={paymentPhone}
                            onChange={(e) => setPaymentPhone(e.target.value)}
                            placeholder={
                              isCryptoSelected
                                ? 'Ex. TQn9Y2kh... (optionnel)'
                                : 'N° qui a envoyé le transfert'
                            }
                            className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {isCryptoSelected
                            ? `Hash TXID de transaction${paymentProofImage ? ' (optionnel)' : ''}`
                            : `Référence de transaction${paymentProofImage ? ' (optionnel)' : ''}`}
                        </label>
                        <div className="relative">
                          <Receipt className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={paymentReference}
                            onChange={(e) => setPaymentReference(e.target.value)}
                            placeholder={
                              isCryptoSelected ? 'Ex. 0x8a4f... ou TXID' : 'Ex. OM-98245102'
                            }
                            className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Capture d’écran de la transaction (PNG, JPG, WEBP · max 5 Mo)
                      </label>
                      {!paymentProofImage ? (
                        <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 cursor-pointer text-xs text-slate-600 dark:text-slate-300 transition-colors">
                          <Upload className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <span>Importer une capture d’écran du reçu ou transfert</span>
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
                              alt="Aperçu capture de paiement"
                              className="w-12 h-12 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{paymentProofName || 'Capture prête'}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Sera vérifiée par le Super Admin
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentProofImage(null);
                              setPaymentProofName('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                          >
                            <X className="w-3 h-3" />
                            Retirer
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={regLoading || profiles.length === 0}
                    className="w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors"
                  >
                    {regLoading ? 'Création du dossier...' : 'Envoyer l’inscription et le justificatif'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                      Connexion à votre espace
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Accès réservé aux abonnés Trader Maître et au Super Admin de la plateforme.
                    </p>
                  </div>

                  {loginError && (
                    <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                      {loginError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Adresse e-mail
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="trader@domaine.com"
                        className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Mot de passe
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors"
                  >
                    {loginLoading ? 'Connexion...' : 'Se connecter'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17]">
        <div className="max-w-[1200px] mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-display font-semibold text-slate-800 dark:text-slate-200">
              Account Manager
            </span>
            <span aria-hidden="true">·</span>
            <span>Plateforme SaaS Multi-Compte MetaTrader 5</span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Thème clair' : 'Thème sombre'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
