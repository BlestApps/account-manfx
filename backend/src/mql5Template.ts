import type { LotMode, RiskBasis } from './shared/lotCalculator.ts';

function escapeMqlString(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

export function generateMql5EaCode(params: {
  serverUrl: string;
  accountRole: 'master' | 'client';
  accountLabel: string;
  login: string;
  lotMode: LotMode;
  lotValue: number;
  maxLot: number;
  riskBasis: RiskBasis;
  bridgeTokenPlaceholder: string;
}): string {
  const isMaster = params.accountRole === 'master';
  const cleanUrl = escapeMqlString(params.serverUrl.replace(/\/+$/, ''));
  const cleanToken = escapeMqlString(params.bridgeTokenPlaceholder);
  const cleanLogin = escapeMqlString(params.login);

  return `//+------------------------------------------------------------------+
//|                                   AccountManager_MT5_Bridge.mq5  |
//|              Account Manager MAM — Connecteur Temps Réel MT5     |
//+------------------------------------------------------------------+
#property copyright "Account Manager MAM"
#property version   "4.33"
#property strict

#include <Trade\\Trade.mqh>
CTrade g_trade;

#define AM_DEF_SERVER_URL     "${cleanUrl}"
#define AM_DEF_BRIDGE_TOKEN   "${cleanToken}"
#define AM_DEF_EXPECTED_LOGIN "${cleanLogin}"
#define AM_DEF_HEARTBEAT_MS   2500
#define AM_DEF_SLIPPAGE       30
#define AM_DEF_MAGIC_NUMBER   550055

input string           InpServerUrl        = AM_DEF_SERVER_URL;   // URL Serveur Account Manager
input string           InpBridgeToken      = AM_DEF_BRIDGE_TOKEN; // Jeton Bridge pré-configuré (${cleanLogin})
input int              InpHeartbeatMs      = AM_DEF_HEARTBEAT_MS; // Intervalle détection Solde/Equity & Commandes (ms)
input int              InpSlippage         = AM_DEF_SLIPPAGE;     // Slippage maximum (points)
input ulong            InpMagicNumber      = AM_DEF_MAGIC_NUMBER; // Magic Number Account Manager
input bool             InpPersistParams    = true;                // Sauvegarder automatiquement les paramètres EA dans MT5
input bool             InpResetSavedParams = false;               // Réinitialiser la sauvegarde et forcer les Inputs actuels
input bool             InpShowHudPanel     = true;                // Afficher le panneau d'état HUD sur le graphique
input ENUM_BASE_CORNER InpHudCorner        = CORNER_LEFT_UPPER;   // Coin d'affichage du panneau HUD

string g_effServerUrl      = AM_DEF_SERVER_URL;
string g_effBridgeToken    = AM_DEF_BRIDGE_TOKEN;
string g_effTokenExpiresAt = "";
string g_effTokenMode      = "unlimited";
int    g_effHeartbeatMs    = AM_DEF_HEARTBEAT_MS;
int    g_effSlippage       = AM_DEF_SLIPPAGE;
ulong  g_effMagicNumber    = AM_DEF_MAGIC_NUMBER;

bool   g_firstHeartbeatLogged  = false;
long   g_resolvedLoginId       = 0;
ulong  g_lastTokenWarnTick     = 0;
bool   g_loginMismatchLogged   = false;
bool   g_tokenRejected         = false;
string g_lastRejectedToken     = "";
bool   g_tokenRejectedLogged   = false;
bool   g_fallbackAttempted     = false;
string g_effTokenSource        = "compiled";
ulong  g_netBackoffUntilTick   = 0;
int    g_netConsecutiveFails   = 0;
ulong  g_lastNetErrorLogTick   = 0;

string g_hudAccountLabel = "${escapeMqlString(params.accountLabel)}";
${isMaster ? `string g_hudSubText      = "Synchronisation...";
string g_hudSubState     = "warn";` : ''}
string g_hudTokenText    = "Synchronisation...";
string g_hudTokenState   = "warn";
string g_hudBeText       = "Synchronisation...";
string g_hudBeState      = "off";
string g_hudTrailText    = "Synchronisation...";
string g_hudTrailState   = "off";
string g_hudPerfText     = "Net 0.00 · WR 0.0% (0/0)";
string g_hudBreakdown    = "+0.00 / -0.00";
double g_hudNetPnl       = 0.0;
string g_hudDailyText    = "0.00";
double g_hudDailyPnl     = 0.0;
bool   g_hudDailyLocked  = false;
bool   g_hudHasData      = false;

string TrimText(string s)
{
   StringTrimLeft(s);
   StringTrimRight(s);
   return s;
}

string NormalizeUrlText(string u)
{
   u = TrimText(u);
   while(StringLen(u) > 0 && StringSubstr(u, StringLen(u) - 1, 1) == "/")
      u = StringSubstr(u, 0, StringLen(u) - 1);
   return u;
}

string SanitizeTokenText(string tok)
{
   StringReplace(tok, "\\r", "");
   StringReplace(tok, "\\n", "");
   StringReplace(tok, "\\t", "");
   StringReplace(tok, " ", "");
   // Strip invisible Unicode spaces / BOM often introduced by copy-paste
   string nbsp = ShortToString(0x00A0);
   string zwsp = ShortToString(0x200B);
   string zwnj = ShortToString(0x200C);
   string zwj  = ShortToString(0x200D);
   string bom  = ShortToString(0xFEFF);
   StringReplace(tok, nbsp, "");
   StringReplace(tok, zwsp, "");
   StringReplace(tok, zwnj, "");
   StringReplace(tok, zwj, "");
   StringReplace(tok, bom, "");
   return TrimText(tok);
}

string MaskTokenForLog(const string tok)
{
   string t = SanitizeTokenText(tok);
   int len = StringLen(t);
   if(len == 0) return "<vide>";
   if(len <= 10) return "<court len=" + IntegerToString(len) + ">";
   return StringSubstr(t, 0, 8) + "•••• (len=" + IntegerToString(len) + ")";
}

bool IsTokenPlaceholder(const string tok)
{
   string t = TrimText(tok);
   if(StringLen(t) < 16) return true;
   if(StringFind(t, "collez le jeton") >= 0) return true;
   if(StringFind(t, "•") >= 0) return true;
   if(StringFind(t, "?") >= 0) return true;
   if(StringFind(t, " ") >= 0) return true;
   return false;
}

string GetConfigFilename()
{
   long loginId = AccountInfoInteger(ACCOUNT_LOGIN);
   if(loginId <= 0) return "";
   return "AM_Bridge_Config_" + IntegerToString(loginId) + ".cfg";
}

void SaveConfigFile(const string rawUrl, const string rawTok, const int rawHb, const int rawSlip, const ulong rawMagic)
{
   if(!InpPersistParams) return;
   string fname = GetConfigFilename();
   if(StringLen(fname) == 0) return;
   int h = FileOpen(fname, FILE_WRITE | FILE_TXT | FILE_UNICODE | FILE_COMMON);
   if(h == INVALID_HANDLE) return;

   string effTokSanitized = SanitizeTokenText(g_effBridgeToken);
   bool effTokRejected = g_tokenRejected || (StringLen(g_lastRejectedToken) > 0 && effTokSanitized == g_lastRejectedToken);
   string safeEffTok = (IsTokenPlaceholder(g_effBridgeToken) || effTokRejected) ? "" : effTokSanitized;
   string safeEffExp = effTokRejected ? "" : g_effTokenExpiresAt;
   string safeEffMode = effTokRejected ? "unlimited" : g_effTokenMode;
   string rawTokSanitized = SanitizeTokenText(rawTok);
   bool rawTokRejected = (StringLen(g_lastRejectedToken) > 0 && rawTokSanitized == g_lastRejectedToken);
   string safeRawTok = (IsTokenPlaceholder(rawTok) || rawTokRejected) ? "" : rawTokSanitized;
   string safeDefTok = IsTokenPlaceholder(AM_DEF_BRIDGE_TOKEN) ? "" : SanitizeTokenText(AM_DEF_BRIDGE_TOKEN);

   FileWriteString(h, "eff_url=" + g_effServerUrl + "\\n");
   FileWriteString(h, "eff_token=" + safeEffTok + "\\n");
   FileWriteString(h, "eff_token_expires_at=" + safeEffExp + "\\n");
   FileWriteString(h, "eff_token_mode=" + safeEffMode + "\\n");
   FileWriteString(h, "eff_hb=" + IntegerToString(g_effHeartbeatMs) + "\\n");
   FileWriteString(h, "eff_slip=" + IntegerToString(g_effSlippage) + "\\n");
   FileWriteString(h, "eff_magic=" + IntegerToString((long)g_effMagicNumber) + "\\n");
   FileWriteString(h, "inp_url=" + rawUrl + "\\n");
   FileWriteString(h, "inp_token=" + safeRawTok + "\\n");
   FileWriteString(h, "inp_hb=" + IntegerToString(rawHb) + "\\n");
   FileWriteString(h, "inp_slip=" + IntegerToString(rawSlip) + "\\n");
   FileWriteString(h, "inp_magic=" + IntegerToString((long)rawMagic) + "\\n");
   FileWriteString(h, "def_url=" + NormalizeUrlText(AM_DEF_SERVER_URL) + "\\n");
   FileWriteString(h, "def_token=" + safeDefTok + "\\n");
   FileClose(h);
}

bool ParseIsoUtcToDatetime(const string isoStr, datetime &outDt)
{
   string s = TrimText(isoStr);
   if(StringLen(s) < 10) return false;
   // Expected ISO format: YYYY-MM-DDTHH:MM:SSZ or YYYY-MM-DD HH:MM:SS
   string datePart = StringSubstr(s, 0, 10);
   StringReplace(datePart, "-", ".");
   string timePart = "23:59:59";
   if(StringLen(s) >= 19)
   {
      timePart = StringSubstr(s, 11, 8);
   }
   datetime parsed = StringToTime(datePart + " " + timePart);
   if(parsed <= 0) return false;
   outDt = parsed;
   return true;
}

bool IsTokenCacheExpired(const string expiresAt, const string mode)
{
   if(mode == "unlimited" || StringLen(TrimText(expiresAt)) == 0) return false;
   datetime expDt = 0;
   if(!ParseIsoUtcToDatetime(expiresAt, expDt)) return false;
   return (TimeGMT() > expDt);
}

bool LoadConfigFile(string &sEffUrl, string &sEffTok,
                    string &sEffTokExp, string &sEffTokMode,
                    int &sEffHb, int &sEffSlip, ulong &sEffMagic,
                    string &sInpUrl, string &sInpTok, int &sInpHb, int &sInpSlip, ulong &sInpMagic,
                    string &sDefUrl, string &sDefTok)
{
   string fname = GetConfigFilename();
   if(StringLen(fname) == 0 || !FileIsExist(fname, FILE_COMMON)) return false;
   int h = FileOpen(fname, FILE_READ | FILE_TXT | FILE_UNICODE | FILE_COMMON);
   if(h == INVALID_HANDLE) return false;

   sEffUrl = ""; sEffTok = ""; sEffTokExp = ""; sEffTokMode = "unlimited";
   sEffHb = 0; sEffSlip = -1; sEffMagic = 0;
   sInpUrl = ""; sInpTok = ""; sInpHb = 0; sInpSlip = -1; sInpMagic = 0;
   sDefUrl = ""; sDefTok = "";

   while(!FileIsEnding(h))
   {
      string line = FileReadString(h);
      StringReplace(line, "\\r", "");
      StringTrimRight(line);
      int eq = StringFind(line, "=");
      if(eq <= 0) continue;
      string k = StringSubstr(line, 0, eq);
      string v = StringSubstr(line, eq + 1);
      if(k == "eff_url") sEffUrl = v;
      else if(k == "eff_token") sEffTok = v;
      else if(k == "eff_token_expires_at") sEffTokExp = v;
      else if(k == "eff_token_mode") sEffTokMode = v;
      else if(k == "eff_hb") sEffHb = (int)StringToInteger(v);
      else if(k == "eff_slip") sEffSlip = (int)StringToInteger(v);
      else if(k == "eff_magic") sEffMagic = (ulong)StringToInteger(v);
      else if(k == "inp_url") sInpUrl = v;
      else if(k == "inp_token") sInpTok = v;
      else if(k == "inp_hb") sInpHb = (int)StringToInteger(v);
      else if(k == "inp_slip") sInpSlip = (int)StringToInteger(v);
      else if(k == "inp_magic") sInpMagic = (ulong)StringToInteger(v);
      else if(k == "def_url") sDefUrl = v;
      else if(k == "def_token") sDefTok = v;
   }
   FileClose(h);
   return true;
}

void LoadAndResolveParameters()
{
   g_resolvedLoginId = AccountInfoInteger(ACCOUNT_LOGIN);
   string rawUrl   = NormalizeUrlText(InpServerUrl);
   string rawTok   = IsTokenPlaceholder(InpBridgeToken) ? TrimText(InpBridgeToken) : SanitizeTokenText(InpBridgeToken);
   int    rawHb    = MathMax(500, InpHeartbeatMs);
   int    rawSlip  = MathMax(0, InpSlippage);
   ulong  rawMagic = InpMagicNumber > 0 ? InpMagicNumber : AM_DEF_MAGIC_NUMBER;

   string defUrl   = NormalizeUrlText(AM_DEF_SERVER_URL);
   string defTok   = IsTokenPlaceholder(AM_DEF_BRIDGE_TOKEN) ? TrimText(AM_DEF_BRIDGE_TOKEN) : SanitizeTokenText(AM_DEF_BRIDGE_TOKEN);

   g_effServerUrl        = rawUrl;
   g_effBridgeToken      = rawTok;
   g_effTokenSource      = (rawTok == defTok) ? "compiled" : "input";
   g_effHeartbeatMs      = rawHb;
   g_effSlippage         = rawSlip;
   g_effMagicNumber      = rawMagic;
   g_tokenRejected       = false;
   g_tokenRejectedLogged = false;
   g_fallbackAttempted   = false;

   if(!InpPersistParams || InpResetSavedParams)
   {
      g_lastRejectedToken = "";
      if(InpPersistParams && g_resolvedLoginId > 0)
         SaveConfigFile(rawUrl, rawTok, rawHb, rawSlip, rawMagic);
      Print("[Account Manager] Paramètres EA initialisés depuis les Inputs actuels (source=", g_effTokenSource, ", token=", MaskTokenForLog(g_effBridgeToken), ").");
      return;
   }

   if(g_resolvedLoginId <= 0)
   {
      Print("[Account Manager] Compte MT5 pas encore identifié (login=0), résolution reportée.");
      return;
   }

   string sEffUrl, sEffTok, sEffTokExp, sEffTokMode, sInpUrl, sInpTok, sDefUrl, sDefTok;
   int    sEffHb, sEffSlip, sInpHb, sInpSlip;
   ulong  sEffMagic, sInpMagic;

   if(!LoadConfigFile(sEffUrl, sEffTok, sEffTokExp, sEffTokMode,
                      sEffHb, sEffSlip, sEffMagic,
                      sInpUrl, sInpTok, sInpHb, sInpSlip, sInpMagic, sDefUrl, sDefTok))
   {
      SaveConfigFile(rawUrl, rawTok, rawHb, rawSlip, rawMagic);
      return;
   }

   int reason = UninitializeReason();
   bool userEditedInputs = (reason == REASON_PARAMETERS);
   bool compiledUrlUpdated = (StringLen(defUrl) > 0 && defUrl != sDefUrl);
   string lowerCachedUrl = sEffUrl;
   StringToLower(lowerCachedUrl);
   bool cachedIsFrontend = (StringFind(lowerCachedUrl, ".vercel.app") >= 0);

   // 1. Server URL (priorité : édition manuelle Inputs -> nouvelle URL backend compilée -> purge auto *.vercel.app -> cache valide)
   if(userEditedInputs && rawUrl != sInpUrl && StringLen(rawUrl) > 0)
      g_effServerUrl = rawUrl;
   else if(compiledUrlUpdated && StringLen(defUrl) > 0)
   {
      g_effServerUrl = defUrl;
      Print("[Account Manager] Nouvelle URL backend compilée appliquée automatiquement : ", g_effServerUrl);
   }
   else if(cachedIsFrontend && StringLen(defUrl) > 0)
   {
      g_effServerUrl = defUrl;
      Print("[Account Manager] URL frontend Vercel détectée dans le cache — corrigée automatiquement vers le backend : ", g_effServerUrl);
   }
   else if(rawUrl != defUrl && rawUrl != sInpUrl && StringLen(rawUrl) > 0)
      g_effServerUrl = rawUrl;
   else if(StringLen(sEffUrl) > 0)
      g_effServerUrl = NormalizeUrlText(sEffUrl);

   // 2. Bridge Token (priorité : édition manuelle Inputs -> nouveau .mq5 compilé -> Input différent -> cache valide)
   g_effTokenExpiresAt = sEffTokExp;
   g_effTokenMode      = (StringLen(sEffTokMode) > 0) ? sEffTokMode : "unlimited";
   bool cachedExpired  = IsTokenCacheExpired(sEffTokExp, g_effTokenMode);

   if(userEditedInputs && !IsTokenPlaceholder(rawTok) && rawTok != sInpTok)
   {
      g_effBridgeToken    = SanitizeTokenText(rawTok);
      g_effTokenSource    = "input";
      g_effTokenExpiresAt = "";
      g_effTokenMode      = "unlimited";
   }
   else if(!IsTokenPlaceholder(defTok) && defTok != sDefTok)
   {
      // Newly downloaded/recompiled .mq5 MUST override stale chart-retained InpBridgeToken
      g_effBridgeToken    = SanitizeTokenText(defTok);
      g_effTokenSource    = "compiled";
      g_effTokenExpiresAt = "";
      g_effTokenMode      = "unlimited";
   }
   else if(!IsTokenPlaceholder(rawTok) && rawTok != defTok)
   {
      g_effBridgeToken    = SanitizeTokenText(rawTok);
      g_effTokenSource    = "input";
      g_effTokenExpiresAt = "";
      g_effTokenMode      = "unlimited";
   }
   else if(!IsTokenPlaceholder(sEffTok) && !cachedExpired)
   {
      g_effBridgeToken = SanitizeTokenText(sEffTok);
      g_effTokenSource = "cache";
   }
   else if(!IsTokenPlaceholder(rawTok))
   {
      g_effBridgeToken    = SanitizeTokenText(rawTok);
      g_effTokenSource    = "compiled";
      g_effTokenExpiresAt = "";
      g_effTokenMode      = "unlimited";
   }
   else
   {
      if(cachedExpired && !IsTokenPlaceholder(sEffTok))
         Print("[Account Manager] Jeton Bridge en cache expiré (", sEffTokExp, "). Régénérez ou collez un nouveau jeton.");
      g_effBridgeToken = rawTok;
      g_effTokenSource = "compiled";
   }

   if(SanitizeTokenText(g_effBridgeToken) != g_lastRejectedToken)
   {
      g_lastRejectedToken   = "";
      g_tokenRejected       = false;
      g_tokenRejectedLogged = false;
   }

   // 3. Heartbeat Ms
   if(userEditedInputs && rawHb != sInpHb)
      g_effHeartbeatMs = rawHb;
   else if(rawHb != AM_DEF_HEARTBEAT_MS && rawHb != sInpHb)
      g_effHeartbeatMs = rawHb;
   else if(sEffHb >= 500)
      g_effHeartbeatMs = sEffHb;

   // 4. Slippage
   if(userEditedInputs && rawSlip != sInpSlip)
      g_effSlippage = rawSlip;
   else if(rawSlip != AM_DEF_SLIPPAGE && rawSlip != sInpSlip)
      g_effSlippage = rawSlip;
   else if(sEffSlip >= 0)
      g_effSlippage = sEffSlip;

   // 5. Magic Number
   if(userEditedInputs && rawMagic != sInpMagic && rawMagic > 0)
      g_effMagicNumber = rawMagic;
   else if(rawMagic != AM_DEF_MAGIC_NUMBER && rawMagic != sInpMagic && rawMagic > 0)
      g_effMagicNumber = rawMagic;
   else if(sEffMagic > 0)
      g_effMagicNumber = sEffMagic;

   SaveConfigFile(rawUrl, rawTok, rawHb, rawSlip, rawMagic);
   Print("[Account Manager] Configuration EA persistée chargée (login=", g_resolvedLoginId,
         ", URL=", g_effServerUrl,
         ", Heartbeat=", g_effHeartbeatMs, "ms, Slippage=", g_effSlippage,
         ", Magic=", g_effMagicNumber, ")");
}

//------------------------------------------------------------------+
// Garde anti-écho pour distinguer commandes Web vs actions MT5
//------------------------------------------------------------------+
struct SelfExecGuard
{
   ulong  ticket;
   string action;
   string amComment;
   ulong  expiresTick;
};

SelfExecGuard g_selfGuards[64];
int g_selfGuardCursor = 0;

void RegisterSelfGuard(const ulong ticket, const string action, const string amComment, const ulong ttlMs = 15000)
{
   g_selfGuards[g_selfGuardCursor].ticket      = ticket;
   g_selfGuards[g_selfGuardCursor].action      = action;
   g_selfGuards[g_selfGuardCursor].amComment   = amComment;
   g_selfGuards[g_selfGuardCursor].expiresTick = GetTickCount64() + ttlMs;
   g_selfGuardCursor = (g_selfGuardCursor + 1) % 64;
}

bool HasActiveSelfGuard(const ulong ticket, const string action, const string amComment)
{
   ulong now = GetTickCount64();
   for(int i = 0; i < 64; i++)
   {
      if(g_selfGuards[i].expiresTick <= now) continue;
      if(g_selfGuards[i].action != action) continue;
      if(ticket > 0 && g_selfGuards[i].ticket == ticket) return true;
      if(StringLen(amComment) > 0 && g_selfGuards[i].amComment == amComment) return true;
   }
   return false;
}

struct SentMasterEvent
{
   string key;
   ulong  expiresTick;
};

SentMasterEvent g_sentEvents[64];
int g_sentEventCursor = 0;

bool IsDuplicateMasterEvent(const string key, const ulong ttlMs = 15000)
{
   ulong now = GetTickCount64();
   for(int i = 0; i < 64; i++)
   {
      if(g_sentEvents[i].expiresTick > now && g_sentEvents[i].key == key)
         return true;
   }
   g_sentEvents[g_sentEventCursor].key = key;
   g_sentEvents[g_sentEventCursor].expiresTick = now + ttlMs;
   g_sentEventCursor = (g_sentEventCursor + 1) % 64;
   return false;
}

struct PartialTpItem
{
   ulong  ticket;
   long   signalId;
   string symbol;
   string amComment;
   bool   isBuy;
   double initialLot;
   double tp1;
   double tp2;
   double tp3;
   bool   tp1Done;
   bool   tp2Done;
};

PartialTpItem g_partials[];

string GetPartialStoreFilename()
{
   return "AM_PartialTP_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + ".txt";
}

void SavePartialItems()
{
   string fname = GetPartialStoreFilename();
   int h = FileOpen(fname, FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(h == INVALID_HANDLE) return;
   int n = ArraySize(g_partials);
   for(int i = 0; i < n; i++)
   {
      string line = StringFormat(
         "%I64u|%I64d|%s|%s|%d|%.2f|%.5f|%.5f|%.5f|%d|%d",
         g_partials[i].ticket,
         g_partials[i].signalId,
         g_partials[i].symbol,
         g_partials[i].amComment,
         g_partials[i].isBuy ? 1 : 0,
         g_partials[i].initialLot,
         g_partials[i].tp1,
         g_partials[i].tp2,
         g_partials[i].tp3,
         g_partials[i].tp1Done ? 1 : 0,
         g_partials[i].tp2Done ? 1 : 0
      );
      FileWriteString(h, line + "\\n");
   }
   FileClose(h);
}

void LoadPartialItems()
{
   ArrayResize(g_partials, 0);
   string fname = GetPartialStoreFilename();
   if(!FileIsExist(fname, FILE_COMMON)) return;
   int h = FileOpen(fname, FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(h == INVALID_HANDLE) return;
   while(!FileIsEnding(h))
   {
      string line = FileReadString(h);
      StringTrimRight(line);
      if(StringLen(line) == 0) continue;
      string parts[];
      if(StringSplit(line, '|', parts) >= 11)
      {
         int idx = ArraySize(g_partials);
         ArrayResize(g_partials, idx + 1);
         g_partials[idx].ticket     = (ulong)StringToInteger(parts[0]);
         g_partials[idx].signalId   = StringToInteger(parts[1]);
         g_partials[idx].symbol     = parts[2];
         g_partials[idx].amComment  = parts[3];
         g_partials[idx].isBuy      = (StringToInteger(parts[4]) == 1);
         g_partials[idx].initialLot = StringToDouble(parts[5]);
         g_partials[idx].tp1        = StringToDouble(parts[6]);
         g_partials[idx].tp2        = StringToDouble(parts[7]);
         g_partials[idx].tp3        = StringToDouble(parts[8]);
         g_partials[idx].tp1Done    = (StringToInteger(parts[9]) == 1);
         g_partials[idx].tp2Done    = (StringToInteger(parts[10]) == 1);
      }
   }
   FileClose(h);
}

void UpsertPartialItem(const ulong ticket, const long signalId, const string sym, const string amComment,
                       const bool isBuy, const double initialLot, const double tp1, const double tp2, const double tp3)
{
   int n = ArraySize(g_partials);
   for(int i = 0; i < n; i++)
   {
      if(g_partials[i].ticket == ticket || (signalId > 0 && g_partials[i].signalId == signalId))
      {
         g_partials[i].ticket    = ticket;
         g_partials[i].symbol    = sym;
         g_partials[i].amComment = amComment;
         g_partials[i].isBuy     = isBuy;
         if(initialLot > 0.0) g_partials[i].initialLot = initialLot;
         g_partials[i].tp1       = tp1;
         g_partials[i].tp2       = tp2;
         g_partials[i].tp3       = tp3;
         SavePartialItems();
         return;
      }
   }
   ArrayResize(g_partials, n + 1);
   g_partials[n].ticket     = ticket;
   g_partials[n].signalId   = signalId;
   g_partials[n].symbol     = sym;
   g_partials[n].amComment  = amComment;
   g_partials[n].isBuy      = isBuy;
   g_partials[n].initialLot = initialLot;
   g_partials[n].tp1        = tp1;
   g_partials[n].tp2        = tp2;
   g_partials[n].tp3        = tp3;
   g_partials[n].tp1Done    = false;
   g_partials[n].tp2Done    = false;
   SavePartialItems();
}

void RemovePartialItemAt(const int idx)
{
   int n = ArraySize(g_partials);
   if(idx < 0 || idx >= n) return;
   for(int i = idx; i < n - 1; i++)
      g_partials[i] = g_partials[i + 1];
   ArrayResize(g_partials, n - 1);
}

// Forward declarations
double NormalizeVolumeForSymbol(const string sym, const double rawLot);

ulong FindExactCommentPosition(const string amComment)
{
   if(StringLen(amComment) == 0) return 0;
   int total = PositionsTotal();
   for(int i = total - 1; i >= 0; i--)
   {
      ulong posTicket = PositionGetTicket(i);
      if(posTicket == 0 || !PositionSelectByTicket(posTicket)) continue;
      if(PositionGetString(POSITION_COMMENT) == amComment)
         return posTicket;
   }
   return 0;
}

ulong FindPositionByOrderIdentifier(const ulong origTicket)
{
   if(origTicket == 0) return 0;
   int total = PositionsTotal();
   for(int i = total - 1; i >= 0; i--)
   {
      ulong posTicket = PositionGetTicket(i);
      if(posTicket == 0 || !PositionSelectByTicket(posTicket)) continue;
      if((ulong)PositionGetInteger(POSITION_IDENTIFIER) == origTicket)
         return posTicket;
   }
   if(HistoryOrderSelect(origTicket))
   {
      ulong posId = (ulong)HistoryOrderGetInteger(origTicket, ORDER_POSITION_ID);
      if(posId > 0 && PositionSelectByTicket(posId))
         return posId;
   }
   return 0;
}

void CheckPartialCloseTargets()
{
   int n = ArraySize(g_partials);
   if(n == 0) return;

   bool changed = false;
   g_trade.SetExpertMagicNumber(g_effMagicNumber);
   g_trade.SetDeviationInPoints(g_effSlippage);

   for(int i = n - 1; i >= 0; i--)
   {
      ulong posTicket = g_partials[i].ticket;
      if(!PositionSelectByTicket(posTicket))
      {
         ulong byIdent = FindPositionByOrderIdentifier(g_partials[i].ticket);
         ulong byComment = byIdent > 0 ? byIdent : FindExactCommentPosition(g_partials[i].amComment);
         if(byComment > 0 && PositionSelectByTicket(byComment))
         {
            posTicket = byComment;
            g_partials[i].ticket = byComment;
            changed = true;
         }
         else
         {
            if(OrderSelect(g_partials[i].ticket))
               continue; // Ordre en attente pas encore déclenché
            RemovePartialItemAt(i);
            changed = true;
            continue;
         }
      }

      string sym    = PositionGetString(POSITION_SYMBOL);
      double curVol = PositionGetDouble(POSITION_VOLUME);
      double minLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
      if(minLot <= 0.0) minLot = 0.01;

      double bid = SymbolInfoDouble(sym, SYMBOL_BID);
      double ask = SymbolInfoDouble(sym, SYMBOL_ASK);
      bool hasTp1 = (g_partials[i].tp1 > 0.0);
      bool hasTp2 = (g_partials[i].tp2 > 0.0);
      bool hasTp3 = (g_partials[i].tp3 > 0.0);
      int tpCount = (hasTp1 ? 1 : 0) + (hasTp2 ? 1 : 0) + (hasTp3 ? 1 : 0);
      if(tpCount <= 1) continue;

      if(!g_partials[i].tp1Done && hasTp1 && (hasTp2 || hasTp3))
      {
         bool hit1 = g_partials[i].isBuy ? (bid >= g_partials[i].tp1) : (ask > 0.0 && ask <= g_partials[i].tp1);
         if(hit1)
         {
            double ratio = (tpCount >= 3) ? (1.0 / 3.0) : 0.5;
            double closeVol = NormalizeVolumeForSymbol(sym, g_partials[i].initialLot * ratio);
            if(closeVol >= minLot && (curVol - closeVol) >= (minLot - 0.0001))
            {
               RegisterSelfGuard(posTicket, "CLOSE", g_partials[i].amComment, 10000);
               if(g_trade.PositionClosePartial(posTicket, closeVol, g_effSlippage))
               {
                  Print("[Account Manager] Clôture partielle TP1 exécutée : ", closeVol, " lot sur ", sym, " (Ticket ", posTicket, ")");
                  g_partials[i].tp1Done = true;
                  changed = true;
                  if(PositionSelectByTicket(posTicket))
                     curVol = PositionGetDouble(POSITION_VOLUME);
               }
            }
            else
            {
               g_partials[i].tp1Done = true;
               changed = true;
            }
         }
      }

      if(!g_partials[i].tp2Done && hasTp2 && hasTp3)
      {
         bool hit2 = g_partials[i].isBuy ? (bid >= g_partials[i].tp2) : (ask > 0.0 && ask <= g_partials[i].tp2);
         if(hit2)
         {
            double ratio2 = hasTp1 ? (1.0 / 3.0) : 0.5;
            double closeVol2 = NormalizeVolumeForSymbol(sym, g_partials[i].initialLot * ratio2);
            if(closeVol2 >= minLot && (curVol - closeVol2) >= (minLot - 0.0001))
            {
               RegisterSelfGuard(posTicket, "CLOSE", g_partials[i].amComment, 10000);
               if(g_trade.PositionClosePartial(posTicket, closeVol2, g_effSlippage))
               {
                  Print("[Account Manager] Clôture partielle TP2 exécutée : ", closeVol2, " lot sur ", sym, " (Ticket ", posTicket, ")");
                  g_partials[i].tp2Done = true;
                  changed = true;
               }
            }
            else
            {
               g_partials[i].tp2Done = true;
               changed = true;
            }
         }
      }
   }

   if(changed) SavePartialItems();
}

//+------------------------------------------------------------------+
//| Utilitaire HTTP UTF-8 sans octet nul final                       |
//+------------------------------------------------------------------+
string CleanServerUrl()
{
   return NormalizeUrlText(g_effServerUrl);
}

string CleanBridgeToken()
{
   return SanitizeTokenText(g_effBridgeToken);
}

int SendHttpRequestToUrl(const string baseUrl, const string method, const string path,
                         const string jsonBody, const string token, string &responseOut, int &lastErrOut)
{
   char data[];
   char result[];
   string resHeaders = "";
   string headers = "User-Agent: AccountManagerMT5Bridge/4.33\\r\\nAccept: application/json\\r\\n";
   if(StringLen(token) > 0)
      headers += "X-Bridge-Token: " + token + "\\r\\n";

   if(method == "POST")
   {
      headers += "Content-Type: application/json; charset=utf-8\\r\\n";
      StringToCharArray(jsonBody, data, 0, WHOLE_ARRAY, CP_UTF8);
      int sz = ArraySize(data);
      if(sz > 0 && data[sz - 1] == 0)
         ArrayResize(data, sz - 1);
   }
   else
   {
      ArrayResize(data, 0);
   }

   ResetLastError();
   // 10s timeout prevents premature 1003/5202 drops during Render cold starts or TLS handshakes
   int status = WebRequest(method, baseUrl + path, headers, 10000, data, result, resHeaders);
   if(status == -1)
   {
      lastErrOut = GetLastError();
      responseOut = "";
      return -1;
   }
   lastErrOut = 0;
   responseOut = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return status;
}

bool IsHtmlOrNonJsonResponse(const string body)
{
   string trimmed = TrimText(body);
   if(StringLen(trimmed) == 0) return false;
   string head = StringSubstr(trimmed, 0, 24);
   StringToLower(head);
   if(StringFind(head, "<!doctype") >= 0 || StringFind(head, "<html") >= 0 || StringFind(head, "<head") >= 0)
      return true;
   ushort firstCh = StringGetCharacter(trimmed, 0);
   if(firstCh != '{' && firstCh != '[')
      return true;
   return false;
}

bool HandleUnauthorizedToken(const string rejectedToken, const string endpointPath, const string serverResp)
{
   string rejected = SanitizeTokenText(rejectedToken);
   string failedSource = g_effTokenSource;
   g_lastRejectedToken = rejected;

   string rawUrl   = NormalizeUrlText(InpServerUrl);
   string rawTok   = IsTokenPlaceholder(InpBridgeToken) ? TrimText(InpBridgeToken) : SanitizeTokenText(InpBridgeToken);
   string defTok   = IsTokenPlaceholder(AM_DEF_BRIDGE_TOKEN) ? "" : SanitizeTokenText(AM_DEF_BRIDGE_TOKEN);
   int    rawHb    = MathMax(500, InpHeartbeatMs);
   int    rawSlip  = MathMax(0, InpSlippage);
   ulong  rawMagic = InpMagicNumber > 0 ? InpMagicNumber : AM_DEF_MAGIC_NUMBER;

   if(!g_fallbackAttempted)
   {
      string candidate = "";
      string candidateSource = "fallback";
      if(!IsTokenPlaceholder(defTok) && defTok != rejected)
      {
         candidate = defTok;
         candidateSource = "compiled";
      }
      else if(!IsTokenPlaceholder(rawTok) && rawTok != rejected)
      {
         candidate = rawTok;
         candidateSource = "input";
      }

      if(StringLen(candidate) > 0)
      {
         g_fallbackAttempted   = true;
         g_tokenRejected       = false;
         g_tokenRejectedLogged = false;
         g_effBridgeToken      = candidate;
         g_effTokenSource      = candidateSource;
         g_effTokenExpiresAt   = "";
         g_effTokenMode        = "unlimited";
         SaveConfigFile(rawUrl, rawTok, rawHb, rawSlip, rawMagic);
         Print("[Account Manager] Jeton rejeté (HTTP 401 sur ", endpointPath,
               ", source=", failedSource, ", token=", MaskTokenForLog(rejected),
               ") : cache purgé, tentative automatique avec source=", candidateSource,
               " (", MaskTokenForLog(candidate), ").");
         return true;
      }
   }

   g_tokenRejected     = true;
   g_effTokenExpiresAt = "";
   g_effTokenMode      = "unlimited";
   SaveConfigFile(rawUrl, rawTok, rawHb, rawSlip, rawMagic);

   if(!g_tokenRejectedLogged)
   {
      g_tokenRejectedLogged = true;
      string respSnippet = StringSubstr(TrimText(serverResp), 0, 200);
      Print("[Account Manager] HTTP 401 sur ", CleanServerUrl(), endpointPath,
            " | source=", failedSource,
            " | token=", MaskTokenForLog(rejected),
            " | réponse=", respSnippet,
            " — Cache AM_Bridge_Config purgé. Vérifiez que le jeton a été généré sur cette même URL serveur.");
   }
   g_hudTokenText  = "Jeton invalide (401)";
   g_hudTokenState = "danger";
   RenderHudPanel();
   return false;
}

void ResetTransientBackoff()
{
   g_netConsecutiveFails = 0;
   g_netBackoffUntilTick = 0;
}

void ApplyTransientBackoff(const string hudLabel)
{
   g_netConsecutiveFails++;
   int delayMs = 5000;
   if(g_netConsecutiveFails == 2) delayMs = 10000;
   else if(g_netConsecutiveFails == 3) delayMs = 20000;
   else if(g_netConsecutiveFails >= 4) delayMs = 30000;
   g_netBackoffUntilTick = GetTickCount64() + (ulong)delayMs;
   g_hudTokenText  = hudLabel;
   g_hudTokenState = "warn";
   RenderHudPanel();
}

bool ShouldLogNetErrorNow()
{
   ulong nowTick = GetTickCount64();
   if(g_lastNetErrorLogTick == 0 || (nowTick - g_lastNetErrorLogTick) >= 15000)
   {
      g_lastNetErrorLogTick = nowTick;
      return true;
   }
   return false;
}

int SendHttpRequest(const string method, const string path, const string jsonBody, string &responseOut)
{
   if(g_tokenRejected)
   {
      g_hudTokenText  = "Jeton invalide (401)";
      g_hudTokenState = "danger";
      RenderHudPanel();
      responseOut = "";
      return -3;
   }

   bool isRoutinePoll = (path == "/api/bridge/heartbeat" || StringFind(path, "/api/bridge/commands") == 0);
   if(isRoutinePoll && g_netBackoffUntilTick > 0 && GetTickCount64() < g_netBackoffUntilTick)
   {
      responseOut = "";
      return -4;
   }

   string token = CleanBridgeToken();
   if(IsTokenPlaceholder(token))
   {
      ulong nowTick = GetTickCount64();
      if(g_lastTokenWarnTick == 0 || (nowTick - g_lastTokenWarnTick) > 15000)
      {
         g_lastTokenWarnTick = nowTick;
         Print("[Account Manager] Jeton Bridge absent ou invalide (source=", g_effTokenSource,
               ", token=", MaskTokenForLog(token), "). Retéléchargez un EA pré-configuré depuis l'interface web.");
      }
      g_hudTokenText  = "EA non configuré (retéléchargez)";
      g_hudTokenState = "danger";
      RenderHudPanel();
      responseOut = "";
      return -1;
   }

   string targetUrl = CleanServerUrl();
   int err = 0;
   int status = SendHttpRequestToUrl(targetUrl, method, path, jsonBody, token, responseOut, err);

   // Never purge a valid token if the server reports temporary Supabase hydration
   if(status == 503 && StringFind(responseOut, "SERVER_HYDRATING") >= 0)
   {
      if(ShouldLogNetErrorNow())
      {
         Print("[Account Manager] Serveur Render en cours de synchronisation Supabase (HTTP 503) — jeton conservé, reprise automatique.");
      }
      ApplyTransientBackoff("Sync Supabase (503)...");
      return 503;
   }

   if(status == 502 || status == 503 || status == 504)
   {
      if(ShouldLogNetErrorNow())
      {
         Print("[Account Manager] Erreur temporaire serveur HTTP ", status, " sur ", path,
               " (redémarrage ou réveil Render) — jeton conservé, reprise automatique progressive.");
      }
      ApplyTransientBackoff("Serveur occupé (" + IntegerToString(status) + ")");
      return status;
   }

   if(status == 401 && !IsHtmlOrNonJsonResponse(responseOut))
   {
      if(StringFind(responseOut, "SERVER_HYDRATING") >= 0)
      {
         ApplyTransientBackoff("Sync Supabase...");
         return 503;
      }
      if(HandleUnauthorizedToken(token, path, responseOut))
      {
         token = CleanBridgeToken();
         status = SendHttpRequestToUrl(targetUrl, method, path, jsonBody, token, responseOut, err);
         if(status == 401 && !IsHtmlOrNonJsonResponse(responseOut))
         {
            HandleUnauthorizedToken(token, path, responseOut);
            return 401;
         }
      }
      else
      {
         return 401;
      }
   }

   if(status == -1)
   {
      if(ShouldLogNetErrorNow())
      {
         string errHint = "Autorisez cette URL dans Outils -> Options -> Expert Advisors -> WebRequest.";
         if(err == 1003)
            errHint = "Erreur réseau/TLS MT5 (1003 : coupure socket ou timeout de lecture). Vérifiez la connexion internet/pare-feu ; reprise automatique en cours.";
         else if(err == 5202)
            errHint = "Timeout serveur (5202 : Render en réveil / cold start). Reprise automatique en cours.";
         else if(err == 5203)
            errHint = "Échec de requête WebRequest (5203). Vérifiez l'URL HTTPS Render et l'autorisation SSL/TLS.";
         else if(err == 4014)
            errHint = "URL non autorisée dans MT5 (4014). Ajoutez exactement " + targetUrl + " dans Outils -> Options -> Expert Advisors -> WebRequest.";
         Print("[Account Manager] Erreur WebRequest (", err, ") vers ", targetUrl, path, " — ", errHint);
      }
      ApplyTransientBackoff("Réseau (" + IntegerToString(err) + ")");
      return -1;
   }

   if(IsHtmlOrNonJsonResponse(responseOut))
   {
      if(ShouldLogNetErrorNow())
      {
         Print("[Account Manager] Réponse HTML/non-JSON (HTTP ", status, ") sur ", path,
               " depuis ", targetUrl, " — vérifiez InpServerUrl (utilisez l'URL backend Render, jamais l'URL frontend Vercel).");
      }
      ApplyTransientBackoff("URL invalide (" + IntegerToString(status) + ")");
      responseOut = "";
      return -2;
   }

   if(status >= 200 && status < 300)
   {
      ResetTransientBackoff();
      g_tokenRejected       = false;
      g_tokenRejectedLogged = false;
      g_lastRejectedToken   = "";
      g_fallbackAttempted   = false;
      return status;
   }

   Print("[Account Manager] Réponse HTTP ", status, " sur ", path, " : ", StringSubstr(responseOut, 0, 240));
   return status;
}

void UpdateBridgeRuntimeFromResponse(const string resp)
{
   if(g_tokenRejected) return;
   bool dirty = false;
   string srvTokMode = JsonExtractString(resp, "bridge_token_validity_mode", "");
   string srvTokExp  = JsonExtractString(resp, "bridge_token_expires_at", "");
   if(StringLen(srvTokMode) > 0 && srvTokMode != g_effTokenMode)
   {
      g_effTokenMode = srvTokMode;
      dirty = true;
   }
   if(srvTokExp != g_effTokenExpiresAt && (StringLen(srvTokExp) > 0 || srvTokMode == "unlimited"))
   {
      g_effTokenExpiresAt = (srvTokMode == "unlimited") ? "" : srvTokExp;
      dirty = true;
   }

   if(dirty && g_resolvedLoginId > 0)
   {
      SaveConfigFile(NormalizeUrlText(InpServerUrl),
                     IsTokenPlaceholder(InpBridgeToken) ? TrimText(InpBridgeToken) : SanitizeTokenText(InpBridgeToken),
                     MathMax(500, InpHeartbeatMs),
                     MathMax(0, InpSlippage),
                     InpMagicNumber > 0 ? InpMagicNumber : AM_DEF_MAGIC_NUMBER);
   }
}

//+------------------------------------------------------------------+
//| Extraction JSON légère sans dépendance externe                   |
//+------------------------------------------------------------------+
string DecodeJsonStringEscapes(const string raw)
{
   string out = "";
   int len = StringLen(raw);
   for(int i = 0; i < len; i++)
   {
      ushort ch = StringGetCharacter(raw, i);
      if(ch == '\\\\' && i + 1 < len)
      {
         ushort nxt = StringGetCharacter(raw, i + 1);
         if(nxt == 'u' && i + 5 < len)
         {
            int code = 0;
            bool okHex = true;
            for(int k = 0; k < 4; k++)
            {
               ushort h = StringGetCharacter(raw, i + 2 + k);
               int d = -1;
               if(h >= '0' && h <= '9') d = (int)(h - '0');
               else if(h >= 'a' && h <= 'f') d = 10 + (int)(h - 'a');
               else if(h >= 'A' && h <= 'F') d = 10 + (int)(h - 'A');
               if(d < 0) { okHex = false; break; }
               code = (code << 4) | d;
            }
            if(okHex)
            {
               out += ShortToString((ushort)code);
               i += 5;
               continue;
            }
         }
         else if(nxt == '"' || nxt == '\\\\' || nxt == '/')
         {
            out += ShortToString(nxt);
            i++;
            continue;
         }
         else if(nxt == 'n' || nxt == 'r' || nxt == 't')
         {
            out += " ";
            i++;
            continue;
         }
      }
      out += ShortToString(ch);
   }
   return out;
}

string JsonExtractString(const string json, const string key, const string fallback = "")
{
   string pattern = "\\"" + key + "\\":";
   int idx = StringFind(json, pattern);
   if(idx < 0) return fallback;
   int start = idx + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '\\t'))
      start++;
   if(start >= len) return fallback;
   if(StringSubstr(json, start, 4) == "null") return fallback;
   if(StringGetCharacter(json, start) != '"') return fallback;
   start++;
   int end = start;
   while(end < len)
   {
      ushort ch = StringGetCharacter(json, end);
      if(ch == '"' && (end == start || StringGetCharacter(json, end - 1) != '\\\\'))
         break;
      end++;
   }
   return DecodeJsonStringEscapes(StringSubstr(json, start, end - start));
}

bool JsonExtractBool(const string json, const string key, const bool fallback = false)
{
   string pattern = "\\"" + key + "\\":";
   int idx = StringFind(json, pattern);
   if(idx < 0) return fallback;
   int start = idx + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '\\t'))
      start++;
   if(start >= len) return fallback;
   if(StringSubstr(json, start, 4) == "true") return true;
   if(StringSubstr(json, start, 5) == "false") return false;
   return fallback;
}

double JsonExtractDouble(const string json, const string key, const double fallback = 0.0)
{
   string pattern = "\\"" + key + "\\":";
   int idx = StringFind(json, pattern);
   if(idx < 0) return fallback;
   int start = idx + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '\\t'))
      start++;
   if(start >= len) return fallback;
   if(StringSubstr(json, start, 4) == "null") return fallback;
   if(StringGetCharacter(json, start) == '"') start++;
   int end = start;
   while(end < len)
   {
      ushort ch = StringGetCharacter(json, end);
      if((ch >= '0' && ch <= '9') || ch == '.' || ch == '-' || ch == '+')
         end++;
      else
         break;
   }
   if(end <= start) return fallback;
   return StringToDouble(StringSubstr(json, start, end - start));
}

long JsonExtractLong(const string json, const string key, const long fallback = 0)
{
   return (long)MathRound(JsonExtractDouble(json, key, (double)fallback));
}

//+------------------------------------------------------------------+
//| Panneau HUD graphique sur le chart MT5                           |
//+------------------------------------------------------------------+
color HudColorFromState(const string state)
{
   if(state == "ok" || state == "triggered") return C'52,211,153';
   if(state == "warn") return C'251,191,36';
   if(state == "armed") return C'96,165,250';
   if(state == "danger") return C'248,113,113';
   return C'148,163,184';
}

void DeleteHudObjects()
{
   for(int i = ObjectsTotal(0, 0, -1) - 1; i >= 0; i--)
   {
      string name = ObjectName(0, i, 0, -1);
      if(StringFind(name, "AM_HUD_") == 0)
         ObjectDelete(0, name);
   }
}

void UpsertHudRect(const string name, const int xDist, const int yDist, const int w, const int h,
                   const color bgColor, const color borderColor, const int borderWidth = 1)
{
   if(ObjectFind(0, name) < 0)
      ObjectCreate(0, name, OBJ_RECTANGLE_LABEL, 0, 0, 0);
   ObjectSetInteger(0, name, OBJPROP_CORNER, InpHudCorner);
   ObjectSetInteger(0, name, OBJPROP_XDISTANCE, xDist);
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, yDist);
   ObjectSetInteger(0, name, OBJPROP_XSIZE, w);
   ObjectSetInteger(0, name, OBJPROP_YSIZE, h);
   ObjectSetInteger(0, name, OBJPROP_BGCOLOR, bgColor);
   ObjectSetInteger(0, name, OBJPROP_BORDER_TYPE, BORDER_FLAT);
   ObjectSetInteger(0, name, OBJPROP_COLOR, borderColor);
   ObjectSetInteger(0, name, OBJPROP_WIDTH, borderWidth);
   ObjectSetInteger(0, name, OBJPROP_BACK, false);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
   ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
}

void UpsertHudLabel(const string name, const int xDist, const int yDist, const string text,
                    const color clr, const int fontSize = 9, const string fontName = "Segoe UI")
{
   if(ObjectFind(0, name) < 0)
      ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
   ObjectSetInteger(0, name, OBJPROP_CORNER, InpHudCorner);
   ObjectSetInteger(0, name, OBJPROP_ANCHOR, ANCHOR_LEFT_UPPER);
   ObjectSetInteger(0, name, OBJPROP_XDISTANCE, xDist);
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, yDist);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
   ObjectSetString(0, name, OBJPROP_FONT, fontName);
   ObjectSetInteger(0, name, OBJPROP_FONTSIZE, fontSize);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   ObjectSetInteger(0, name, OBJPROP_BACK, false);
   ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
   ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
}

void RenderHudPanel()
{
   if(!InpShowHudPanel)
   {
      DeleteHudObjects();
      ChartRedraw(0);
      return;
   }

   int panelW  = 420;
   int panelH  = ${isMaster ? '196' : '176'};
   int marginX = 14;
   int marginY = 26;
   bool isRight  = (InpHudCorner == CORNER_RIGHT_UPPER || InpHudCorner == CORNER_RIGHT_LOWER);
   bool isBottom = (InpHudCorner == CORNER_LEFT_LOWER  || InpHudCorner == CORNER_RIGHT_LOWER);
   int baseX = isRight  ? (marginX + panelW) : marginX;
   int baseY = isBottom ? (marginY + panelH) : marginY;

   int valDx = 120;
   int lblDx = 12;

   UpsertHudRect("AM_HUD_BG", baseX, baseY, panelW, panelH, C'15,23,42', C'51,65,85', 1);
   UpsertHudRect("AM_HUD_HDR", baseX, baseY, panelW, 26, ${isMaster ? "C'30,58,138'" : "C'6,78,59'"}, C'51,65,85', 1);

   string titleTxt = "ACCOUNT MANAGER MAM · ${isMaster ? 'MAÎTRE' : 'CLIENT'} (" + g_hudAccountLabel + ")";
   UpsertHudLabel("AM_HUD_TITLE",
                  isRight ? (baseX - lblDx) : (baseX + lblDx),
                  isBottom ? (baseY - 5) : (baseY + 5),
                  titleTxt, C'248,250,252', 9, "Segoe UI Semibold");

   color mutedClr = C'148,163,184';
   color textClr  = C'226,232,240';

   int yOff = ${isMaster ? '20' : '0'};
${isMaster ? `   // Row 1: Abonnement (Maître uniquement)
   int y1 = isBottom ? (baseY - 34) : (baseY + 34);
   UpsertHudLabel("AM_HUD_L1", isRight ? (baseX - lblDx) : (baseX + lblDx), y1, "Abonnement", mutedClr, 9);
   UpsertHudLabel("AM_HUD_V1", isRight ? (baseX - valDx) : (baseX + valDx), y1, g_hudSubText, HudColorFromState(g_hudSubState), 9, "Consolas");
` : ''}
   // Jeton Bridge
   int y2 = isBottom ? (baseY - (34 + yOff)) : (baseY + (34 + yOff));
   UpsertHudLabel("AM_HUD_L2", isRight ? (baseX - lblDx) : (baseX + lblDx), y2, "Jeton Bridge", mutedClr, 9);
   UpsertHudLabel("AM_HUD_V2", isRight ? (baseX - valDx) : (baseX + valDx), y2, g_hudTokenText, HudColorFromState(g_hudTokenState), 9, "Consolas");

   // Divider 1
   UpsertHudRect("AM_HUD_DIV1",
                 isRight ? (baseX - 10) : (baseX + 10),
                 isBottom ? (baseY - (53 + yOff)) : (baseY + (53 + yOff)),
                 panelW - 20, 1, C'30,41,59', C'30,41,59', 0);

   // Break-Even
   int y3 = isBottom ? (baseY - (60 + yOff)) : (baseY + (60 + yOff));
   UpsertHudLabel("AM_HUD_L3", isRight ? (baseX - lblDx) : (baseX + lblDx), y3, "Break-Even", mutedClr, 9);
   UpsertHudLabel("AM_HUD_V3", isRight ? (baseX - valDx) : (baseX + valDx), y3, g_hudBeText, HudColorFromState(g_hudBeState), 9, "Consolas");

   // Trailing Stop
   int y4 = isBottom ? (baseY - (80 + yOff)) : (baseY + (80 + yOff));
   UpsertHudLabel("AM_HUD_L4", isRight ? (baseX - lblDx) : (baseX + lblDx), y4, "Trailing Stop", mutedClr, 9);
   UpsertHudLabel("AM_HUD_V4", isRight ? (baseX - valDx) : (baseX + valDx), y4, g_hudTrailText, HudColorFromState(g_hudTrailState), 9, "Consolas");

   // Divider 2
   UpsertHudRect("AM_HUD_DIV2",
                 isRight ? (baseX - 10) : (baseX + 10),
                 isBottom ? (baseY - (99 + yOff)) : (baseY + (99 + yOff)),
                 panelW - 20, 1, C'30,41,59', C'30,41,59', 0);

   // Profit Net / Winrate
   int y5 = isBottom ? (baseY - (106 + yOff)) : (baseY + (106 + yOff));
   color perfClr = !g_hudHasData ? mutedClr : (g_hudNetPnl > 0.001 ? C'52,211,153' : (g_hudNetPnl < -0.001 ? C'248,113,113' : textClr));
   UpsertHudLabel("AM_HUD_L5", isRight ? (baseX - lblDx) : (baseX + lblDx), y5, "Bilan Global", mutedClr, 9);
   UpsertHudLabel("AM_HUD_V5", isRight ? (baseX - valDx) : (baseX + valDx), y5, g_hudPerfText, perfClr, 9, "Consolas");

   // Gains / Pertes bruts
   int y6 = isBottom ? (baseY - (126 + yOff)) : (baseY + (126 + yOff));
   UpsertHudLabel("AM_HUD_L6", isRight ? (baseX - lblDx) : (baseX + lblDx), y6, "Gains / Pertes", mutedClr, 9);
   UpsertHudLabel("AM_HUD_V6", isRight ? (baseX - valDx) : (baseX + valDx), y6, g_hudBreakdown, g_hudHasData ? textClr : mutedClr, 9, "Consolas");

   // Gain jour / Profit max journalier
   int y7 = isBottom ? (baseY - (148 + yOff)) : (baseY + (148 + yOff));
   color dailyClr = !g_hudHasData
      ? mutedClr
      : (g_hudDailyLocked
            ? C'251,191,36'
            : (g_hudDailyPnl > 0.001 ? C'52,211,153' : (g_hudDailyPnl < -0.001 ? C'248,113,113' : textClr)));
   UpsertHudLabel("AM_HUD_L7", isRight ? (baseX - lblDx) : (baseX + lblDx), y7, "Gain / Max Jour", mutedClr, 9);
   UpsertHudLabel("AM_HUD_V7", isRight ? (baseX - valDx) : (baseX + valDx), y7, g_hudDailyText, dailyClr, 9, "Consolas");

   ChartRedraw(0);
}

void UpdateHudStateFromResponse(const string resp)
{
   if(StringFind(resp, "\\"hud_token_text\\"") < 0) return;
   string accLbl = JsonExtractString(resp, "hud_account_label", "");
   if(StringLen(accLbl) > 0) g_hudAccountLabel = accLbl;
${isMaster ? `   g_hudSubText     = JsonExtractString(resp, "hud_sub_text", g_hudSubText);
   g_hudSubState    = JsonExtractString(resp, "hud_sub_state", g_hudSubState);
` : ''}   g_hudTokenText   = JsonExtractString(resp, "hud_token_text", g_hudTokenText);
   g_hudTokenState  = JsonExtractString(resp, "hud_token_state", g_hudTokenState);
   g_hudBeText      = JsonExtractString(resp, "hud_be_text", g_hudBeText);
   g_hudBeState     = JsonExtractString(resp, "hud_be_state", g_hudBeState);
   g_hudTrailText   = JsonExtractString(resp, "hud_trail_text", g_hudTrailText);
   g_hudTrailState  = JsonExtractString(resp, "hud_trail_state", g_hudTrailState);
   g_hudPerfText    = JsonExtractString(resp, "hud_perf_text", g_hudPerfText);
   g_hudBreakdown   = JsonExtractString(resp, "hud_pnl_breakdown", g_hudBreakdown);
   g_hudNetPnl      = JsonExtractDouble(resp, "hud_net_pnl", g_hudNetPnl);
   g_hudDailyText   = JsonExtractString(resp, "hud_daily_text", g_hudDailyText);
   g_hudDailyPnl    = JsonExtractDouble(resp, "hud_daily_pnl", g_hudDailyPnl);
   g_hudDailyLocked = JsonExtractBool(resp, "hud_daily_locked", g_hudDailyLocked);
   g_hudHasData     = true;
   RenderHudPanel();
}

//+------------------------------------------------------------------+
//| Résolution automatique du symbole broker (suffixes .m, pro, etc) |
//+------------------------------------------------------------------+
string CompactBrokerSymbol(const string s)
{
   string upper = s;
   StringToUpper(upper);
   string out = "";
   int len = StringLen(upper);
   for(int i = 0; i < len; i++)
   {
      ushort ch = StringGetCharacter(upper, i);
      if((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9'))
         out += ShortToString(ch);
   }
   return out;
}

string ResolveBrokerSymbol(const string baseSym)
{
   if(StringLen(baseSym) == 0) return _Symbol;
   if(SymbolSelect(baseSym, true)) return baseSym;

   string upperBase = baseSym;
   StringToUpper(upperBase);
   string compactBase = CompactBrokerSymbol(baseSym);
   string compactBaseNoIdx = compactBase;
   int idxPos = StringFind(compactBaseNoIdx, "INDEX");
   if(idxPos > 2 && idxPos == StringLen(compactBaseNoIdx) - 5)
      compactBaseNoIdx = StringSubstr(compactBaseNoIdx, 0, idxPos);

   int total = SymbolsTotal(false);
   // 1. Exact case-insensitive or compact alphanumeric match
   for(int i = 0; i < total; i++)
   {
      string candidate = SymbolName(i, false);
      string upperCand = candidate;
      StringToUpper(upperCand);
      if(upperCand == upperBase || (StringLen(compactBase) > 0 && CompactBrokerSymbol(candidate) == compactBase))
      {
         if(SymbolSelect(candidate, true))
            return candidate;
      }
   }

   // 2. Prefix / suffix match (e.g., Volatility 75 Index.m or BOOM1000 vs Boom 1000 Index)
   for(int i = 0; i < total; i++)
   {
      string candidate = SymbolName(i, false);
      string upperCand = candidate;
      StringToUpper(upperCand);
      string compactCand = CompactBrokerSymbol(candidate);
      if(StringFind(upperCand, upperBase) == 0 ||
         (StringLen(compactBase) >= 4 && StringFind(compactCand, compactBase) == 0) ||
         (StringLen(compactBaseNoIdx) >= 5 && (compactCand == compactBaseNoIdx || StringFind(compactCand, compactBaseNoIdx) == 0)))
      {
         if(SymbolSelect(candidate, true))
            return candidate;
      }
   }
   return baseSym;
}

double NormalizeVolumeForSymbol(const string sym, const double rawLot)
{
   double minLot  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double maxLot  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   double stepLot = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   if(minLot <= 0) minLot = 0.01;
   if(maxLot <= 0) maxLot = 100.0;
   if(stepLot <= 0) stepLot = 0.01;

   double clamped = MathMax(minLot, MathMin(maxLot, rawLot));
   double steps = MathRound(clamped / stepLot);
   return NormalizeDouble(steps * stepLot, 2);
}

//+------------------------------------------------------------------+
//| Recherche position / ordre par ticket ou commentaire exact AM#   |
//+------------------------------------------------------------------+
ulong FindPositionTicket(const string ticketStr, const string amComment, const string sym)
{
   long numericTicket = StringToInteger(ticketStr);
   if(numericTicket > 0 && PositionSelectByTicket((ulong)numericTicket))
      return (ulong)numericTicket;

   if(numericTicket > 0)
   {
      ulong byIdent = FindPositionByOrderIdentifier((ulong)numericTicket);
      if(byIdent > 0) return byIdent;
   }

   ulong byExactComment = FindExactCommentPosition(amComment);
   if(byExactComment > 0) return byExactComment;

   if(StringFind(amComment, "#TP") < 0)
   {
      int total = PositionsTotal();
      for(int i = total - 1; i >= 0; i--)
      {
         ulong posTicket = PositionGetTicket(i);
         if(posTicket == 0 || !PositionSelectByTicket(posTicket)) continue;
         if(PositionGetInteger(POSITION_MAGIC) == (long)g_effMagicNumber && PositionGetString(POSITION_SYMBOL) == sym)
            return posTicket;
      }
   }
   return 0;
}

ulong FindPendingOrderTicket(const string ticketStr, const string amComment, const string sym)
{
   long numericTicket = StringToInteger(ticketStr);
   if(numericTicket > 0 && OrderSelect((ulong)numericTicket))
      return (ulong)numericTicket;

   int total = OrdersTotal();
   for(int i = total - 1; i >= 0; i--)
   {
      ulong ordTicket = OrderGetTicket(i);
      if(ordTicket == 0 || !OrderSelect(ordTicket)) continue;
      if(StringLen(amComment) > 0 && OrderGetString(ORDER_COMMENT) == amComment)
         return ordTicket;
   }

   if(StringFind(amComment, "#TP") < 0)
   {
      for(int i = total - 1; i >= 0; i--)
      {
         ulong ordTicket = OrderGetTicket(i);
         if(ordTicket == 0 || !OrderSelect(ordTicket)) continue;
         if(OrderGetInteger(ORDER_MAGIC) == (long)g_effMagicNumber && OrderGetString(ORDER_SYMBOL) == sym)
            return ordTicket;
      }
   }
   return 0;
}

void ReportCommandResult(const long cmdId, const long signalId, const long tradeExecId, const long tpIndex,
                         const bool ok, const string ticketStr, const int errCode, const string errMsg)
{
   string cleanMsg = errMsg;
   StringReplace(cleanMsg, "\\"", "'");
   StringReplace(cleanMsg, "\\\\", "/");
   string payload = StringFormat(
      "{\\"login\\":\\"%I64d\\",\\"command_id\\":%I64d,\\"signal_id\\":%I64d,\\"trade_execution_id\\":%I64d,\\"tp_index\\":%I64d,\\"status\\":\\"%s\\",\\"ticket\\":\\"%s\\",\\"error_code\\":\\"%d\\",\\"error_message\\":\\"%s\\"}",
      AccountInfoInteger(ACCOUNT_LOGIN), cmdId, signalId, tradeExecId, tpIndex, ok ? "EXECUTED" : "FAILED", ticketStr, errCode, cleanMsg
   );
   string resp = "";
   SendHttpRequest("POST", "/api/bridge/report", payload, resp);
}

void ExecuteSingleCommand(const string cmdJson)
{
   long   cmdId       = JsonExtractLong(cmdJson, "id", 0);
   string action      = JsonExtractString(cmdJson, "action", "");
   long   signalId    = JsonExtractLong(cmdJson, "signalId", 0);
   long   tradeExecId = JsonExtractLong(cmdJson, "tradeExecutionId", 0);
   long   tpIndex     = JsonExtractLong(cmdJson, "tpIndex", 1);
   string tpMode      = JsonExtractString(cmdJson, "tpMode", "split_lot");
   string rawSym      = JsonExtractString(cmdJson, "symbol", _Symbol);
   string sym         = ResolveBrokerSymbol(rawSym);
   string orderType   = JsonExtractString(cmdJson, "orderType", "BUY");
   double rawLot      = JsonExtractDouble(cmdJson, "lot", 0.01);
   double entry       = JsonExtractDouble(cmdJson, "entryPrice", 0.0);
   double sl          = JsonExtractDouble(cmdJson, "sl", 0.0);
   double tp1         = JsonExtractDouble(cmdJson, "tp1", 0.0);
   double tp2         = JsonExtractDouble(cmdJson, "tp2", 0.0);
   double tp3         = JsonExtractDouble(cmdJson, "tp3", 0.0);
   string ticketStr   = JsonExtractString(cmdJson, "ticket", "");
   string cmdComment  = JsonExtractString(cmdJson, "comment", "");
   string amComment   = StringLen(cmdComment) > 0 ? cmdComment : (signalId > 0 ? ("AM#" + IntegerToString(signalId)) : "AM");

   int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   if(digits <= 0) digits = 5;
   double normSl  = sl > 0.0 ? NormalizeDouble(sl, digits) : 0.0;
   double normTp1 = tp1 > 0.0 ? NormalizeDouble(tp1, digits) : 0.0;
   double normTp2 = tp2 > 0.0 ? NormalizeDouble(tp2, digits) : 0.0;
   double normTp3 = tp3 > 0.0 ? NormalizeDouble(tp3, digits) : 0.0;

   double brokerTp = normTp1;
   if(tpMode == "partial_close")
   {
      if(normTp3 > 0.0) brokerTp = normTp3;
      else if(normTp2 > 0.0) brokerTp = normTp2;
      else brokerTp = normTp1;
   }

   g_trade.SetExpertMagicNumber(g_effMagicNumber);
   g_trade.SetDeviationInPoints(g_effSlippage);

   if(action == "OPEN")
   {
      if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
      {
         ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, false, "", 4752, "Trading algorithmique désactivé dans le terminal MT5.");
         return;
      }

      double vol = NormalizeVolumeForSymbol(sym, rawLot);
      double ask = SymbolInfoDouble(sym, SYMBOL_ASK);
      double bid = SymbolInfoDouble(sym, SYMBOL_BID);
      double normEntry = entry > 0.0 ? NormalizeDouble(entry, digits) : 0.0;
      bool res = false;

      RegisterSelfGuard(0, "OPEN", amComment, 15000);

      if(orderType == "BUY")
         res = g_trade.Buy(vol, sym, ask, normSl, brokerTp, amComment);
      else if(orderType == "SELL")
         res = g_trade.Sell(vol, sym, bid, normSl, brokerTp, amComment);
      else if(orderType == "BUY_LIMIT")
         res = g_trade.BuyLimit(vol, normEntry > 0 ? normEntry : ask, sym, normSl, brokerTp, ORDER_TIME_GTC, 0, amComment);
      else if(orderType == "SELL_LIMIT")
         res = g_trade.SellLimit(vol, normEntry > 0 ? normEntry : bid, sym, normSl, brokerTp, ORDER_TIME_GTC, 0, amComment);
      else if(orderType == "BUY_STOP")
         res = g_trade.BuyStop(vol, normEntry > 0 ? normEntry : ask, sym, normSl, brokerTp, ORDER_TIME_GTC, 0, amComment);
      else if(orderType == "SELL_STOP")
         res = g_trade.SellStop(vol, normEntry > 0 ? normEntry : bid, sym, normSl, brokerTp, ORDER_TIME_GTC, 0, amComment);

      if(res)
      {
         ulong dealTicket  = g_trade.ResultDeal();
         ulong orderTicket = g_trade.ResultOrder();
         ulong realPosOrOrdTicket = orderTicket;
         if(dealTicket > 0 && HistoryDealSelect(dealTicket))
         {
            ulong posId = (ulong)HistoryDealGetInteger(dealTicket, DEAL_POSITION_ID);
            if(posId > 0) realPosOrOrdTicket = posId;
         }
         if(realPosOrOrdTicket == 0) realPosOrOrdTicket = dealTicket;

         RegisterSelfGuard(realPosOrOrdTicket, "OPEN", amComment, 15000);
         if(orderTicket > 0 && orderTicket != realPosOrOrdTicket)
            RegisterSelfGuard(orderTicket, "OPEN", amComment, 15000);

         if(tpMode == "partial_close" && realPosOrOrdTicket > 0 && ((normTp1 > 0.0 && normTp2 > 0.0) || (normTp1 > 0.0 && normTp3 > 0.0) || (normTp2 > 0.0 && normTp3 > 0.0)))
         {
            bool isBuy = (orderType == "BUY" || orderType == "BUY_LIMIT" || orderType == "BUY_STOP");
            UpsertPartialItem(realPosOrOrdTicket, signalId, sym, amComment, isBuy, vol, normTp1, normTp2, normTp3);
         }

         string realTicket = realPosOrOrdTicket > 0 ? IntegerToString((long)realPosOrOrdTicket) : ticketStr;
         Print("[Account Manager] Ordre ", action, " ", orderType, " ", vol, " ", sym, " [", amComment, "] exécuté (Ticket ", realTicket, ")");
         ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, true, realTicket, 0, "Exécuté");
      }
      else
      {
         int retCode = (int)g_trade.ResultRetcode();
         string errDesc = g_trade.ResultRetcodeDescription();
         Print("[Account Manager] Échec OPEN ", sym, " [", amComment, "] : ", retCode, " ", errDesc);
         ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, false, "", retCode, errDesc);
      }
      return;
   }

   if(action == "MODIFY")
   {
      ulong posTicket = FindPositionTicket(ticketStr, amComment, sym);
      if(posTicket > 0)
      {
         RegisterSelfGuard(posTicket, "MODIFY", amComment, 12000);
         bool res = g_trade.PositionModify(posTicket, normSl, brokerTp);
         if(res && tpMode == "partial_close")
         {
            bool isBuy = (orderType == "BUY" || orderType == "BUY_LIMIT" || orderType == "BUY_STOP");
            UpsertPartialItem(posTicket, signalId, sym, amComment, isBuy, 0.0, normTp1, normTp2, normTp3);
         }
         ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, res, IntegerToString((long)posTicket),
                             res ? 0 : (int)g_trade.ResultRetcode(),
                             res ? "Position modifiée" : g_trade.ResultRetcodeDescription());
         return;
      }

      ulong ordTicket = FindPendingOrderTicket(ticketStr, amComment, sym);
      if(ordTicket > 0 && OrderSelect(ordTicket))
      {
         RegisterSelfGuard(ordTicket, "MODIFY", amComment, 12000);
         double ordPrice = entry > 0.0 ? NormalizeDouble(entry, digits) : OrderGetDouble(ORDER_PRICE_OPEN);
         ENUM_ORDER_TYPE_TIME timeType = (ENUM_ORDER_TYPE_TIME)OrderGetInteger(ORDER_TYPE_TIME);
         datetime exp = (datetime)OrderGetInteger(ORDER_TIME_EXPIRATION);
         bool res = g_trade.OrderModify(ordTicket, ordPrice, normSl, brokerTp, timeType, exp);
         if(res && tpMode == "partial_close")
         {
            bool isBuy = (orderType == "BUY" || orderType == "BUY_LIMIT" || orderType == "BUY_STOP");
            UpsertPartialItem(ordTicket, signalId, sym, amComment, isBuy, 0.0, normTp1, normTp2, normTp3);
         }
         ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, res, IntegerToString((long)ordTicket),
                             res ? 0 : (int)g_trade.ResultRetcode(),
                             res ? "Ordre en attente modifié" : g_trade.ResultRetcodeDescription());
         return;
      }

      ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, false, ticketStr, 4753, "Position/ordre introuvable pour modification.");
      return;
   }

   if(action == "CLOSE" || action == "CANCEL")
   {
      ulong posTicket = FindPositionTicket(ticketStr, amComment, sym);
      if(posTicket > 0)
      {
         RegisterSelfGuard(posTicket, "CLOSE", amComment, 15000);
         bool res = g_trade.PositionClose(posTicket, g_effSlippage);
         if(res)
         {
            for(int k = ArraySize(g_partials) - 1; k >= 0; k--)
            {
               if(g_partials[k].ticket == posTicket) { RemovePartialItemAt(k); SavePartialItems(); }
            }
         }
         ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, res, IntegerToString((long)posTicket),
                             res ? 0 : (int)g_trade.ResultRetcode(),
                             res ? "Position clôturée" : g_trade.ResultRetcodeDescription());
         return;
      }

      ulong ordTicket = FindPendingOrderTicket(ticketStr, amComment, sym);
      if(ordTicket > 0)
      {
         RegisterSelfGuard(ordTicket, "CANCEL", amComment, 15000);
         bool res = g_trade.OrderDelete(ordTicket);
         if(res)
         {
            for(int k = ArraySize(g_partials) - 1; k >= 0; k--)
            {
               if(g_partials[k].ticket == ordTicket) { RemovePartialItemAt(k); SavePartialItems(); }
            }
         }
         ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, res, IntegerToString((long)ordTicket),
                             res ? 0 : (int)g_trade.ResultRetcode(),
                             res ? "Ordre annulé" : g_trade.ResultRetcodeDescription());
         return;
      }

      ReportCommandResult(cmdId, signalId, tradeExecId, tpIndex, false, ticketStr, 4753, "Position/ordre déjà fermé ou introuvable.");
      return;
   }
}

void PollAndExecuteCommands()
{
   string response = "";
   string cmdPath = "/api/bridge/commands?login=" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN));
   int status = SendHttpRequest("GET", cmdPath, "", response);
   if(status != 200 || StringLen(response) == 0) return;

   UpdateBridgeRuntimeFromResponse(response);
   UpdateHudStateFromResponse(response);

   int arrIdx = StringFind(response, "\\"commands\\":[");
   if(arrIdx < 0) return;
   int cursor = arrIdx + StringLen("\\"commands\\":[");
   int len = StringLen(response);

   while(cursor < len)
   {
      ushort ch = StringGetCharacter(response, cursor);
      if(ch == ']') break;
      if(ch == '{')
      {
         int depth = 0;
         bool inStr = false;
         int objStart = cursor;
         int objEnd = -1;
         for(int j = cursor; j < len; j++)
         {
            ushort c = StringGetCharacter(response, j);
            if(c == '"' && (j == cursor || StringGetCharacter(response, j - 1) != '\\\\'))
               inStr = !inStr;
            if(!inStr)
            {
               if(c == '{') depth++;
               else if(c == '}')
               {
                  depth--;
                  if(depth == 0)
                  {
                     objEnd = j;
                     break;
                  }
               }
            }
         }
         if(objEnd > objStart)
         {
            string cmdJson = StringSubstr(response, objStart, objEnd - objStart + 1);
            ExecuteSingleCommand(cmdJson);
            cursor = objEnd + 1;
            continue;
         }
      }
      cursor++;
   }
}

bool VerifyExpectedAccountLogin()
{
   long curLogin = AccountInfoInteger(ACCOUNT_LOGIN);
   if(curLogin <= 0) return false;
   string expected = TrimText(AM_DEF_EXPECTED_LOGIN);
   if(StringLen(expected) == 0) return true;
   string currentStr = IntegerToString(curLogin);
   if(currentStr != expected)
   {
      if(!g_loginMismatchLogged)
      {
         g_loginMismatchLogged = true;
         Print("[Account Manager] REFUS : cet EA est configuré pour le compte MT5 #", expected,
               " mais le terminal est connecté sur #", currentStr, ". Aucun ordre ne sera exécuté.");
      }
      g_hudTokenText = "Login MT5 incorrect (attendu " + expected + ")";
      g_hudTokenState = "danger";
      RenderHudPanel();
      return false;
   }
   g_loginMismatchLogged = false;
   return true;
}

//+------------------------------------------------------------------+
//| Initialisation Expert Advisor                                    |
//+------------------------------------------------------------------+
int OnInit()
{
   LoadAndResolveParameters();
   g_trade.SetExpertMagicNumber(g_effMagicNumber);
   g_trade.SetDeviationInPoints(g_effSlippage);
   LoadPartialItems();
   RenderHudPanel();
   EventSetMillisecondTimer(g_effHeartbeatMs);
   Print("[Account Manager] Bridge ${isMaster ? 'MAÎTRE' : 'CLIENT'} v4.33 démarré pour le compte ",
         AccountInfoInteger(ACCOUNT_LOGIN), " (attendu #", AM_DEF_EXPECTED_LOGIN,
         ", source=", g_effTokenSource, ", token=", MaskTokenForLog(g_effBridgeToken),
         ") -> ", g_effServerUrl);
   if(!VerifyExpectedAccountLogin())
   {
      return(INIT_SUCCEEDED);
   }
   SendHeartbeat();
   PollAndExecuteCommands();
   CheckPartialCloseTargets();
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   DeleteHudObjects();
   ChartRedraw(0);
   SavePartialItems();
   if(AccountInfoInteger(ACCOUNT_LOGIN) > 0 && reason != REASON_REMOVE && !IsTokenPlaceholder(g_effBridgeToken) && !g_tokenRejected)
   {
      SaveConfigFile(NormalizeUrlText(InpServerUrl), TrimText(InpBridgeToken),
                     MathMax(500, InpHeartbeatMs), MathMax(0, InpSlippage),
                     InpMagicNumber > 0 ? InpMagicNumber : AM_DEF_MAGIC_NUMBER);
   }
   Print("[Account Manager] Terminal déconnecté (raison=", reason, ")");
}

void OnTick()
{
   CheckPartialCloseTargets();
}

void OnTimer()
{
   long curLogin = AccountInfoInteger(ACCOUNT_LOGIN);
   if(curLogin > 0 && curLogin != g_resolvedLoginId)
   {
      LoadAndResolveParameters();
      g_trade.SetExpertMagicNumber(g_effMagicNumber);
      g_trade.SetDeviationInPoints(g_effSlippage);
   }
   if(!VerifyExpectedAccountLogin())
   {
      return;
   }
   SendHeartbeat();
   PollAndExecuteCommands();
   CheckPartialCloseTargets();
}

string SanitizeJsonText(string txt)
{
   StringReplace(txt, "\\\\", "/");
   StringReplace(txt, "\\"", "'");
   StringReplace(txt, "\\r", " ");
   StringReplace(txt, "\\n", " ");
   return txt;
}

bool ShouldIncludeInBrokerInventory(const string sym)
{
   string u = sym;
   StringToUpper(u);
   if(StringFind(u, "VOLATILITY") >= 0 || StringFind(u, "BOOM") >= 0 || StringFind(u, "CRASH") >= 0 ||
      StringFind(u, "STEP") >= 0 || StringFind(u, "JUMP") >= 0 || StringFind(u, "RANGE") >= 0 ||
      StringFind(u, "DEX") >= 0 || StringFind(u, "DRIFT") >= 0 || StringFind(u, "XAU") >= 0 ||
      StringFind(u, "EURUSD") >= 0 || StringFind(u, "GBPUSD") >= 0 || StringFind(u, "USDJPY") >= 0 ||
      StringFind(u, "NAS100") >= 0 || StringFind(u, "US30") >= 0 || StringFind(u, "BTCUSD") >= 0)
      return true;
   return false;
}

string BuildAvailableSymbolsJson()
{
   string json = "[";
   bool first = true;
   string seen = "|";
   int count = 0;

   // Priority 1: MarketWatch selected symbols
   int mwTotal = SymbolsTotal(true);
   for(int i = 0; i < mwTotal && count < 120; i++)
   {
      string s = SymbolName(i, true);
      if(s == "" || StringFind(seen, "|" + s + "|") >= 0) continue;
      seen += s + "|";
      if(!first) json += ",";
      json += "\\"" + SanitizeJsonText(s) + "\\"";
      first = false;
      count++;
   }

   // Priority 2: Deriv synthetics & majors available in broker catalog
   int allTotal = SymbolsTotal(false);
   for(int i = 0; i < allTotal && count < 120; i++)
   {
      string s = SymbolName(i, false);
      if(s == "" || StringFind(seen, "|" + s + "|") >= 0) continue;
      if(!ShouldIncludeInBrokerInventory(s)) continue;
      seen += s + "|";
      if(!first) json += ",";
      json += "\\"" + SanitizeJsonText(s) + "\\"";
      first = false;
      count++;
   }

   json += "]";
   return json;
}

string BuildLiveQuotesJson()
{
   string candidates[64];
   int candCount = 0;
   candidates[candCount++] = _Symbol;

   int posTotal = MathMin(PositionsTotal(), 12);
   for(int p = 0; p < posTotal && candCount < 64; p++)
   {
      ulong pt = PositionGetTicket(p);
      if(pt > 0 && PositionSelectByTicket(pt))
         candidates[candCount++] = PositionGetString(POSITION_SYMBOL);
   }

   int ordTotal = MathMin(OrdersTotal(), 12);
   for(int o = 0; o < ordTotal && candCount < 64; o++)
   {
      ulong ot = OrderGetTicket(o);
      if(ot > 0 && OrderSelect(ot))
         candidates[candCount++] = OrderGetString(ORDER_SYMBOL);
   }

   string defaults[18] = {
      "XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD",
      "NAS100", "US30", "GER40", "BTCUSD",
      "Volatility 75 Index", "Volatility 75 (1s) Index", "Volatility 100 Index",
      "Boom 1000 Index", "Boom 500 Index", "Crash 1000 Index", "Step Index", "Jump 75 Index"
   };
   for(int d = 0; d < 18 && candCount < 64; d++)
   {
      if(SymbolInfoInteger(defaults[d], SYMBOL_EXIST))
         candidates[candCount++] = defaults[d];
   }

   int mwTotal = MathMin(SymbolsTotal(true), 24);
   for(int m = 0; m < mwTotal && candCount < 64; m++)
      candidates[candCount++] = SymbolName(m, true);

   string json = "{";
   bool first = true;
   string seen = "|";
   int emitted = 0;
   for(int i = 0; i < candCount && emitted < 35; i++)
   {
      string s = candidates[i];
      if(s == "" || StringFind(seen, "|" + s + "|") >= 0) continue;
      seen += s + "|";
      if(!SymbolInfoInteger(s, SYMBOL_EXIST) && !SymbolSelect(s, true)) continue;
      SymbolSelect(s, true);
      double bid = SymbolInfoDouble(s, SYMBOL_BID);
      double ask = SymbolInfoDouble(s, SYMBOL_ASK);
      int dg = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
      if(dg <= 0 || dg > 8) dg = 5;
      if(bid > 0 && ask > 0)
      {
         if(!first) json += ",";
         json += StringFormat("\\"%s\\":{\\"bid\\":%s,\\"ask\\":%s}",
                              SanitizeJsonText(s), DoubleToString(bid, dg), DoubleToString(ask, dg));
         first = false;
         emitted++;
      }
   }
   json += "}";
   return json;
}

string MapOrderTypeToString(const ENUM_ORDER_TYPE otype)
{
   if(otype == ORDER_TYPE_BUY_LIMIT)  return "BUY_LIMIT";
   if(otype == ORDER_TYPE_SELL_LIMIT) return "SELL_LIMIT";
   if(otype == ORDER_TYPE_BUY_STOP)   return "BUY_STOP";
   if(otype == ORDER_TYPE_SELL_STOP)  return "SELL_STOP";
   return "";
}

double GetPositionEntryCommission(const long posIdent)
{
   if(posIdent <= 0) return 0.0;
   if(!HistorySelectByPosition(posIdent)) return 0.0;
   double totalComm = 0.0;
   int deals = HistoryDealsTotal();
   for(int i = 0; i < deals; i++)
   {
      ulong dTicket = HistoryDealGetTicket(i);
      if(dTicket == 0) continue;
      totalComm += HistoryDealGetDouble(dTicket, DEAL_COMMISSION);
   }
   return totalComm;
}

string BuildPositionsJson()
{
   string json = "[";
   bool first = true;
   int total = PositionsTotal();
   int limit = MathMin(total, 60);
   for(int i = 0; i < limit; i++)
   {
      ulong posTicket = PositionGetTicket(i);
      if(posTicket == 0 || !PositionSelectByTicket(posTicket)) continue;
      string sym     = PositionGetString(POSITION_SYMBOL);
      long   ptype   = PositionGetInteger(POSITION_TYPE);
      long   pIdent  = PositionGetInteger(POSITION_IDENTIFIER);
      double vol     = PositionGetDouble(POSITION_VOLUME);
      double pOpen   = PositionGetDouble(POSITION_PRICE_OPEN);
      double pCurr   = PositionGetDouble(POSITION_PRICE_CURRENT);
      double pSl     = PositionGetDouble(POSITION_SL);
      double pTp     = PositionGetDouble(POSITION_TP);
      double profit  = PositionGetDouble(POSITION_PROFIT);
      double swap    = PositionGetDouble(POSITION_SWAP);
      string cmt     = SanitizeJsonText(PositionGetString(POSITION_COMMENT));
      string tStr    = (ptype == POSITION_TYPE_BUY) ? "BUY" : "SELL";
      double comm    = GetPositionEntryCommission(pIdent > 0 ? pIdent : (long)posTicket);

      if(!first) json += ",";
      json += StringFormat(
         "{\\"ticket\\":\\"%I64u\\",\\"identifier\\":\\"%I64d\\",\\"symbol\\":\\"%s\\",\\"type\\":\\"%s\\",\\"lot\\":%.2f,\\"entry_price\\":%.5f,\\"current_price\\":%.5f,\\"sl\\":%.5f,\\"tp\\":%.5f,\\"profit\\":%.2f,\\"swap\\":%.2f,\\"commission\\":%.2f,\\"comment\\":\\"%s\\"}",
         posTicket, pIdent, sym, tStr, vol, pOpen, pCurr, pSl, pTp, profit, swap, comm, cmt
      );
      first = false;
   }
   json += "]";
   return json;
}

string BuildPendingOrdersJson()
{
   string json = "[";
   bool first = true;
   int total = OrdersTotal();
   int limit = MathMin(total, 60);
   for(int i = 0; i < limit; i++)
   {
      ulong ordTicket = OrderGetTicket(i);
      if(ordTicket == 0 || !OrderSelect(ordTicket)) continue;
      ENUM_ORDER_TYPE otype = (ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE);
      string tStr = MapOrderTypeToString(otype);
      if(tStr == "") continue;

      string sym    = OrderGetString(ORDER_SYMBOL);
      double vol    = OrderGetDouble(ORDER_VOLUME_CURRENT);
      double pOpen  = OrderGetDouble(ORDER_PRICE_OPEN);
      double pCurr  = OrderGetDouble(ORDER_PRICE_CURRENT);
      double pSl    = OrderGetDouble(ORDER_SL);
      double pTp    = OrderGetDouble(ORDER_TP);
      string cmt    = SanitizeJsonText(OrderGetString(ORDER_COMMENT));

      if(!first) json += ",";
      json += StringFormat(
         "{\\"ticket\\":\\"%I64u\\",\\"symbol\\":\\"%s\\",\\"type\\":\\"%s\\",\\"lot\\":%.2f,\\"entry_price\\":%.5f,\\"current_price\\":%.5f,\\"sl\\":%.5f,\\"tp\\":%.5f,\\"comment\\":\\"%s\\"}",
         ordTicket, sym, tStr, vol, pOpen, pCurr, pSl, pTp, cmt
      );
      first = false;
   }
   json += "]";
   return json;
}

string BuildRecentDealsJson()
{
   string json = "[";
   bool first = true;
   datetime toTime   = TimeCurrent() + 60;
   datetime fromTime = TimeCurrent() - 86400;
   if(!HistorySelect(fromTime, toTime)) return "[]";

   int total = HistoryDealsTotal();
   int added = 0;
   for(int i = total - 1; i >= 0 && added < 40; i--)
   {
      ulong dTicket = HistoryDealGetTicket(i);
      if(dTicket == 0) continue;
      long entryType = HistoryDealGetInteger(dTicket, DEAL_ENTRY);
      if(entryType != DEAL_ENTRY_OUT && entryType != DEAL_ENTRY_OUT_BY && entryType != DEAL_ENTRY_INOUT) continue;

      long   posId  = HistoryDealGetInteger(dTicket, DEAL_POSITION_ID);
      string sym    = HistoryDealGetString(dTicket, DEAL_SYMBOL);
      double vol    = HistoryDealGetDouble(dTicket, DEAL_VOLUME);
      double price  = HistoryDealGetDouble(dTicket, DEAL_PRICE);
      double profit = HistoryDealGetDouble(dTicket, DEAL_PROFIT);
      double swap   = HistoryDealGetDouble(dTicket, DEAL_SWAP);
      double comm   = HistoryDealGetDouble(dTicket, DEAL_COMMISSION);
      string cmt    = SanitizeJsonText(HistoryDealGetString(dTicket, DEAL_COMMENT));

      if(!first) json += ",";
      json += StringFormat(
         "{\\"position_id\\":\\"%I64d\\",\\"ticket\\":\\"%I64u\\",\\"symbol\\":\\"%s\\",\\"lot\\":%.2f,\\"price\\":%.5f,\\"profit\\":%.2f,\\"swap\\":%.2f,\\"commission\\":%.2f,\\"comment\\":\\"%s\\"}",
         posId, dTicket, sym, vol, price, profit, swap, comm, cmt
      );
      first = false;
      added++;
   }
   json += "]";
   return json;
}

//+------------------------------------------------------------------+
//| Détection automatique Solde, Equity, Positions & Historique      |
//+------------------------------------------------------------------+
void SendHeartbeat()
{
   double balance    = AccountInfoDouble(ACCOUNT_BALANCE);
   double equity     = AccountInfoDouble(ACCOUNT_EQUITY);
   double marginFree = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   long   leverage   = AccountInfoInteger(ACCOUNT_LEVERAGE);
   string currency   = AccountInfoString(ACCOUNT_CURRENCY);
   int    openPos    = PositionsTotal();
   int    pendOrders = OrdersTotal();
   string serverName = AccountInfoString(ACCOUNT_SERVER);

   StringReplace(serverName, "\\"", "'");
   StringReplace(currency, "\\"", "");

   string baseFields = StringFormat(
      "{\\"login\\":\\"%I64d\\",\\"server\\":\\"%s\\",\\"currency\\":\\"%s\\",\\"leverage\\":%I64d,\\"balance\\":%.2f,\\"equity\\":%.2f,\\"margin_free\\":%.2f,\\"open_positions\\":%d,\\"pending_orders\\":%d,\\"mt5_open\\":true",
      AccountInfoInteger(ACCOUNT_LOGIN), serverName, currency, leverage, balance, equity, marginFree, openPos, pendOrders
   );
   string payload = baseFields +
      ",\\"positions\\":" + BuildPositionsJson() +
      ",\\"orders\\":" + BuildPendingOrdersJson() +
      ",\\"history_deals\\":" + BuildRecentDealsJson() +
      ",\\"available_symbols\\":" + BuildAvailableSymbolsJson() +
      ${isMaster ? `",\\"quotes\\":" + BuildLiveQuotesJson() + "}"` : `"}"`};

   string resp = "";
   int status = SendHttpRequest("POST", "/api/bridge/heartbeat", payload, resp);
   if(status == 200)
   {
      UpdateBridgeRuntimeFromResponse(resp);
      UpdateHudStateFromResponse(resp);
      if(!g_firstHeartbeatLogged)
      {
         g_firstHeartbeatLogged = true;
         Print("[Account Manager] Heartbeat synchronisé avec succès : Solde=", DoubleToString(balance, 2),
               " ", currency, " Equity=", DoubleToString(equity, 2));
      }
   }
}

${
  isMaster
    ? `//+------------------------------------------------------------------+
//| Réplication automatique & synchro bidirectionnelle MT5 Maître    |
//+------------------------------------------------------------------+
void NotifyMasterPendingCancel(const ulong orderTicket, const ENUM_ORDER_TYPE otype,
                               const long ordState, const string sym, const string ordComment)
{
   if(orderTicket == 0) return;
   string pendingType = MapOrderTypeToString(otype);
   if(pendingType == "") return;

   if(ordState != ORDER_STATE_CANCELED && ordState != ORDER_STATE_EXPIRED && ordState != ORDER_STATE_REJECTED)
      return;

   if(HasActiveSelfGuard(orderTicket, "CANCEL", ordComment)) return;
   if(IsDuplicateMasterEvent("CANCEL:" + IntegerToString((long)orderTicket), 30000)) return;

   string cleanCmt = SanitizeJsonText(ordComment);
   string payload = StringFormat(
      "{\\"action\\":\\"CANCEL\\",\\"master_ticket\\":\\"MT5-%I64u\\",\\"symbol\\":\\"%s\\",\\"comment\\":\\"%s\\"}",
      orderTicket, sym, cleanCmt
   );
   string resp = "";
   SendHttpRequest("POST", "/api/bridge/master-signal", payload, resp);
}

void OnTradeTransaction(const MqlTradeTransaction& trans,
                        const MqlTradeRequest& request,
                        const MqlTradeResult& result)
{
   if(trans.type == TRADE_TRANSACTION_DEAL_ADD && HistoryDealSelect(trans.deal))
   {
      string dealComment = SanitizeJsonText(HistoryDealGetString(trans.deal, DEAL_COMMENT));
      long   dealMagic   = HistoryDealGetInteger(trans.deal, DEAL_MAGIC);
      long   entryType   = HistoryDealGetInteger(trans.deal, DEAL_ENTRY);
      long   posId       = HistoryDealGetInteger(trans.deal, DEAL_POSITION_ID);
      long   orderId     = HistoryDealGetInteger(trans.deal, DEAL_ORDER);
      string dir         = (trans.deal_type == DEAL_TYPE_BUY) ? "BUY" : "SELL";

      if(entryType == DEAL_ENTRY_OUT || entryType == DEAL_ENTRY_OUT_BY)
      {
         if(HasActiveSelfGuard((ulong)posId, "CLOSE", dealComment)) return;
         if(IsDuplicateMasterEvent("CLOSE:" + IntegerToString(posId) + ":" + IntegerToString((long)trans.deal), 30000)) return;

         string payload = StringFormat(
            "{\\"action\\":\\"CLOSE\\",\\"master_ticket\\":\\"MT5-%I64d\\",\\"order_ticket\\":\\"MT5-%I64d\\",\\"symbol\\":\\"%s\\",\\"order_type\\":\\"%s\\",\\"lot\\":%.2f,\\"entry_price\\":%.5f,\\"profit\\":%.2f,\\"comment\\":\\"%s\\"}",
            posId, orderId, trans.symbol, dir, trans.volume, trans.price,
            HistoryDealGetDouble(trans.deal, DEAL_PROFIT), dealComment
         );
         string resp = "";
         SendHttpRequest("POST", "/api/bridge/master-signal", payload, resp);
         return;
      }

      // Ouverture ou déclenchement d'ordre en attente
      if(HasActiveSelfGuard((ulong)posId, "OPEN", dealComment) ||
         HasActiveSelfGuard((ulong)orderId, "OPEN", dealComment))
         return;

      double slVal = request.sl;
      double tpVal = request.tp;
      if(posId > 0 && PositionSelectByTicket((ulong)posId))
      {
         if(slVal <= 0.0) slVal = PositionGetDouble(POSITION_SL);
         if(tpVal <= 0.0) tpVal = PositionGetDouble(POSITION_TP);
      }

      if(StringFind(dealComment, "AM#") == 0)
      {
         // Ordre en attente issu de la Console Web qui vient de se déclencher sur MT5 Maître
         if(orderId > 0 && IsDuplicateMasterEvent("TRIGGER:" + IntegerToString(posId), 30000)) return;
         string payload = StringFormat(
            "{\\"action\\":\\"TRIGGER\\",\\"master_ticket\\":\\"MT5-%I64d\\",\\"order_ticket\\":\\"MT5-%I64d\\",\\"symbol\\":\\"%s\\",\\"order_type\\":\\"%s\\",\\"lot\\":%.2f,\\"entry_price\\":%.5f,\\"sl\\":%.5f,\\"tp1\\":%.5f,\\"comment\\":\\"%s\\"}",
            posId, orderId, trans.symbol, dir, trans.volume, trans.price, slVal, tpVal, dealComment
         );
         string resp = "";
         SendHttpRequest("POST", "/api/bridge/master-signal", payload, resp);
         return;
      }

      if(dealMagic == (long)g_effMagicNumber && StringLen(dealComment) == 0)
      {
         // Fallback si une autre instance/action interne avec le même Magic vient d'ouvrir
         if(IsDuplicateMasterEvent("OPEN:" + IntegerToString(posId), 15000)) return;
      }
      if(IsDuplicateMasterEvent("OPEN:" + IntegerToString(posId), 15000)) return;

      string payload = StringFormat(
         "{\\"action\\":\\"OPEN\\",\\"master_ticket\\":\\"MT5-%I64d\\",\\"order_ticket\\":\\"MT5-%I64d\\",\\"symbol\\":\\"%s\\",\\"order_type\\":\\"%s\\",\\"lot\\":%.2f,\\"entry_price\\":%.5f,\\"sl\\":%.5f,\\"tp1\\":%.5f,\\"profit\\":%.2f,\\"comment\\":\\"%s\\"}",
         posId, orderId, trans.symbol, dir, trans.volume, trans.price, slVal, tpVal,
         HistoryDealGetDouble(trans.deal, DEAL_PROFIT),
         StringLen(dealComment) > 0 ? dealComment : "MT5 Master"
      );
      string resp = "";
      SendHttpRequest("POST", "/api/bridge/master-signal", payload, resp);
   }
   else if(trans.type == TRADE_TRANSACTION_POSITION)
   {
      string posComment = "";
      double posSl = trans.price_sl;
      double posTp = trans.price_tp;
      string posSym = trans.symbol;
      if(PositionSelectByTicket(trans.position))
      {
         posComment = SanitizeJsonText(PositionGetString(POSITION_COMMENT));
         posSl      = PositionGetDouble(POSITION_SL);
         posTp      = PositionGetDouble(POSITION_TP);
         posSym     = PositionGetString(POSITION_SYMBOL);
      }
      if(HasActiveSelfGuard(trans.position, "MODIFY", posComment)) return;
      string modKey = "MODPOS:" + IntegerToString((long)trans.position) + ":" + DoubleToString(posSl, 5) + ":" + DoubleToString(posTp, 5);
      if(IsDuplicateMasterEvent(modKey, 2000)) return;

      string payload = StringFormat(
         "{\\"action\\":\\"MODIFY\\",\\"master_ticket\\":\\"MT5-%I64u\\",\\"symbol\\":\\"%s\\",\\"sl\\":%.5f,\\"tp1\\":%.5f,\\"comment\\":\\"%s\\"}",
         trans.position, posSym, posSl, posTp, posComment
      );
      string resp = "";
      SendHttpRequest("POST", "/api/bridge/master-signal", payload, resp);
   }
   else if(trans.type == TRADE_TRANSACTION_ORDER_ADD && trans.order > 0 && OrderSelect(trans.order))
   {
      string ordComment = SanitizeJsonText(OrderGetString(ORDER_COMMENT));
      if(HasActiveSelfGuard(trans.order, "OPEN", ordComment)) return;
      if(StringFind(ordComment, "AM#") == 0) return;

      string pendingType = MapOrderTypeToString((ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE));
      if(pendingType == "") return;

      if(IsDuplicateMasterEvent("OPENORD:" + IntegerToString((long)trans.order), 15000)) return;

      string payload = StringFormat(
         "{\\"action\\":\\"OPEN\\",\\"master_ticket\\":\\"MT5-%I64u\\",\\"symbol\\":\\"%s\\",\\"order_type\\":\\"%s\\",\\"lot\\":%.2f,\\"entry_price\\":%.5f,\\"sl\\":%.5f,\\"tp1\\":%.5f,\\"comment\\":\\"%s\\"}",
         trans.order, OrderGetString(ORDER_SYMBOL), pendingType, OrderGetDouble(ORDER_VOLUME_INITIAL),
         OrderGetDouble(ORDER_PRICE_OPEN), OrderGetDouble(ORDER_SL), OrderGetDouble(ORDER_TP),
         StringLen(ordComment) > 0 ? ordComment : "MT5 Master Pending"
      );
      string resp = "";
      SendHttpRequest("POST", "/api/bridge/master-signal", payload, resp);
   }
   else if(trans.type == TRADE_TRANSACTION_ORDER_UPDATE && trans.order > 0 && OrderSelect(trans.order))
   {
      string ordComment = SanitizeJsonText(OrderGetString(ORDER_COMMENT));
      if(HasActiveSelfGuard(trans.order, "MODIFY", ordComment)) return;

      string pendingType = MapOrderTypeToString((ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE));
      if(pendingType == "") return;

      double ordEntry = OrderGetDouble(ORDER_PRICE_OPEN);
      double ordSl    = OrderGetDouble(ORDER_SL);
      double ordTp    = OrderGetDouble(ORDER_TP);
      string modKey = "MODORD:" + IntegerToString((long)trans.order) + ":" + DoubleToString(ordEntry, 5) + ":" + DoubleToString(ordSl, 5) + ":" + DoubleToString(ordTp, 5);
      if(IsDuplicateMasterEvent(modKey, 2000)) return;

      string payload = StringFormat(
         "{\\"action\\":\\"MODIFY\\",\\"master_ticket\\":\\"MT5-%I64u\\",\\"symbol\\":\\"%s\\",\\"entry_price\\":%.5f,\\"sl\\":%.5f,\\"tp1\\":%.5f,\\"comment\\":\\"%s\\"}",
         trans.order, OrderGetString(ORDER_SYMBOL), ordEntry, ordSl, ordTp, ordComment
      );
      string resp = "";
      SendHttpRequest("POST", "/api/bridge/master-signal", payload, resp);
   }
   else if(trans.type == TRADE_TRANSACTION_ORDER_DELETE && trans.order > 0)
   {
      if(HistoryOrderSelect(trans.order))
      {
         NotifyMasterPendingCancel(
            trans.order,
            (ENUM_ORDER_TYPE)HistoryOrderGetInteger(trans.order, ORDER_TYPE),
            HistoryOrderGetInteger(trans.order, ORDER_STATE),
            HistoryOrderGetString(trans.order, ORDER_SYMBOL),
            HistoryOrderGetString(trans.order, ORDER_COMMENT)
         );
      }
      else
      {
         // Fallback si l'historique MT5 n'a pas encore enregistré la suppression au moment de ORDER_DELETE
         long st = (long)trans.order_state;
         if(st == 0 && !OrderSelect(trans.order) && FindPositionByOrderIdentifier(trans.order) == 0)
            st = ORDER_STATE_CANCELED;
         NotifyMasterPendingCancel(trans.order, trans.order_type, st, trans.symbol, "");
      }
   }
   else if(trans.type == TRADE_TRANSACTION_HISTORY_ADD && trans.order > 0)
   {
      if(HistoryOrderSelect(trans.order))
      {
         NotifyMasterPendingCancel(
            trans.order,
            (ENUM_ORDER_TYPE)HistoryOrderGetInteger(trans.order, ORDER_TYPE),
            HistoryOrderGetInteger(trans.order, ORDER_STATE),
            HistoryOrderGetString(trans.order, ORDER_SYMBOL),
            HistoryOrderGetString(trans.order, ORDER_COMMENT)
         );
      }
   }
}`
    : `// Sous-compte Client : exécution pilotée via PollAndExecuteCommands() & CTrade.`
}
`;
}

export function getBridgeChecklist(accountLabel: string, serverUrl?: string): string[] {
  const urlLabel = serverUrl
    ? serverUrl.replace(/\/+$/, '')
    : 'https://votre-backend.onrender.com';
  return [
    `Ce fichier .mq5 (v4.33) est déjà pré-configuré pour « ${accountLabel} » (URL backend Render, jeton Bridge valide et numéro de login MT5 verrouillé).`,
    `Dans MetaTrader 5 → Outils → Options → Expert Advisors, cochez « Autoriser le trading algorithmique » et « Autoriser WebRequest pour les URL listées ».`,
    `Ajoutez exactement cette URL backend dans WebRequest (jamais l’URL Vercel) : ${urlLabel}.`,
    `Compilez dans MetaEditor (F7) et attachez l’EA sur un graphique du bon compte MT5 : son IP publique et ses infos (solde, équité, serveur broker) s’affichent automatiquement et le compte passe en « MT5 Ouvert ».`,
  ];
}
