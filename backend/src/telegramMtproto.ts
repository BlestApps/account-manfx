import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { Logger, LogLevel } from 'telegram/extensions/Logger.js';
import { detectImageBufferType, MAX_TELEGRAM_IMAGE_BYTES } from './telegramService.ts';
import type { TelegramMediaKind, TelegramPersonalDialog } from './types.ts';

interface PendingMtprotoLogin {
  client: TelegramClient;
  apiId: number;
  apiHash: string;
  phone: string;
  phoneCodeHash: string;
  needsPassword: boolean;
  createdAt: number;
}

interface ActiveMtprotoClient {
  client: TelegramClient;
  apiId: number;
  apiHash: string;
  sessionString: string;
}

const pendingMtprotoLogins = new Map<number, PendingMtprotoLogin>();
const activePersonalClients = new Map<number, ActiveMtprotoClient>();

const PENDING_TTL_MS = 10 * 60 * 1000;

function createQuietLogger(): Logger {
  return new Logger(LogLevel.NONE);
}

function formatMtprotoError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Erreur Telegram MTProto.');
  if (/PHONE_NUMBER_INVALID/i.test(raw)) {
    return 'Numéro de téléphone invalide. Utilisez le format international (ex: +33612345678).';
  }
  if (/API_ID_INVALID/i.test(raw)) {
    return 'Identifiants api_id / api_hash invalides (vérifiez sur my.telegram.org).';
  }
  if (/PHONE_CODE_INVALID/i.test(raw)) {
    return 'Code de vérification Telegram incorrect.';
  }
  if (/PHONE_CODE_EXPIRED/i.test(raw)) {
    return 'Le code de vérification a expiré. Demandez un nouveau code.';
  }
  if (/PASSWORD_HASH_INVALID/i.test(raw)) {
    return 'Mot de passe 2FA Telegram incorrect.';
  }
  if (/FLOOD_WAIT_(\d+)/i.test(raw)) {
    const sec = /FLOOD_WAIT_(\d+)/i.exec(raw)?.[1] || '60';
    return `Limite Telegram atteinte : patientez ${sec} secondes avant de réessayer.`;
  }
  if (/CHANNEL_PRIVATE|CHAT_ADMIN_REQUIRED/i.test(raw)) {
    return 'Accès refusé à ce canal par Telegram. Vérifiez que votre compte est bien abonné au canal.';
  }
  if (/USERNAME_NOT_OCCUPIED|USERNAME_INVALID|Cannot find any entity/i.test(raw)) {
    return 'Canal Telegram introuvable pour ce compte personnel.';
  }
  return raw;
}

async function safeDisconnect(client: TelegramClient | undefined) {
  if (!client) return;
  try {
    await client.disconnect();
  } catch {
    // ignore disconnect cleanup errors
  }
}

export async function disconnectPersonalTelegramClient(ownerId: number): Promise<void> {
  const pending = pendingMtprotoLogins.get(ownerId);
  if (pending) {
    pendingMtprotoLogins.delete(ownerId);
    await safeDisconnect(pending.client);
  }
  const active = activePersonalClients.get(ownerId);
  if (active) {
    activePersonalClients.delete(ownerId);
    await safeDisconnect(active.client);
  }
}

export async function startPersonalTelegramLogin(params: {
  ownerId: number;
  apiId: number;
  apiHash: string;
  phoneNumber: string;
}): Promise<{ isCodeViaApp: boolean; phone: string }> {
  const cleanPhone = params.phoneNumber.trim().replace(/\s+/g, '');
  const cleanHash = params.apiHash.trim();
  const apiId = Number(params.apiId);

  if (!Number.isInteger(apiId) || apiId <= 0) {
    throw new Error('API ID Telegram invalide (nombre entier positif attendu depuis my.telegram.org).');
  }
  if (!/^[a-fA-F0-9]{16,64}$/.test(cleanHash)) {
    throw new Error('API Hash Telegram invalide.');
  }
  if (!/^\+?\d{7,18}$/.test(cleanPhone)) {
    throw new Error('Numéro de téléphone invalide (format international recommandé, ex: +33612345678).');
  }

  const prevPending = pendingMtprotoLogins.get(params.ownerId);
  if (prevPending) {
    pendingMtprotoLogins.delete(params.ownerId);
    await safeDisconnect(prevPending.client);
  }

  const client = new TelegramClient(new StringSession(''), apiId, cleanHash, {
    connectionRetries: 3,
    baseLogger: createQuietLogger(),
  });

  try {
    await client.connect();
    const { phoneCodeHash, isCodeViaApp } = await client.sendCode({ apiId, apiHash: cleanHash }, cleanPhone);
    pendingMtprotoLogins.set(params.ownerId, {
      client,
      apiId,
      apiHash: cleanHash,
      phone: cleanPhone,
      phoneCodeHash,
      needsPassword: false,
      createdAt: Date.now(),
    });
    return { isCodeViaApp, phone: cleanPhone };
  } catch (err) {
    await safeDisconnect(client);
    throw new Error(formatMtprotoError(err));
  }
}

export async function verifyPersonalTelegramLogin(params: {
  ownerId: number;
  code?: string;
  password?: string;
}): Promise<
  | {
      status: 'needs_password';
      hint: string;
    }
  | {
      status: 'connected';
      sessionString: string;
      username: string;
      phone: string;
      apiId: number;
      apiHash: string;
    }
> {
  const pending = pendingMtprotoLogins.get(params.ownerId);
  if (!pending || Date.now() - pending.createdAt > PENDING_TTL_MS) {
    if (pending) {
      pendingMtprotoLogins.delete(params.ownerId);
      await safeDisconnect(pending.client);
    }
    throw new Error('Session de vérification expirée. Veuillez redemander un code Telegram.');
  }

  const cleanCode = String(params.code || '').trim().replace(/\s+/g, '');
  const cleanPassword = String(params.password || '');

  try {
    if (!pending.needsPassword) {
      if (!cleanCode) {
        throw new Error('Veuillez saisir le code de vérification Telegram.');
      }
      try {
        await pending.client.invoke(
          new Api.auth.SignIn({
            phoneNumber: pending.phone,
            phoneCodeHash: pending.phoneCodeHash,
            phoneCode: cleanCode,
          })
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/SESSION_PASSWORD_NEEDED/i.test(msg)) {
          pending.needsPassword = true;
          if (!cleanPassword) {
            let hint = '';
            try {
              const pwState = await pending.client.invoke(new Api.account.GetPassword());
              hint = String(pwState.hint || '');
            } catch {
              hint = '';
            }
            return { status: 'needs_password', hint };
          }
        } else {
          throw err;
        }
      }
    }

    if (pending.needsPassword) {
      if (!cleanPassword) {
        throw new Error('Mot de passe 2FA Telegram requis pour ce compte.');
      }
      await pending.client.signInWithPassword(
        { apiId: pending.apiId, apiHash: pending.apiHash },
        {
          password: async () => cleanPassword,
          onError: (err) => {
            throw err;
          },
        }
      );
    }

    const me = (await pending.client.getMe()) as Api.User;
    const username = me?.username
      ? `@${me.username}`
      : [me?.firstName, me?.lastName].filter(Boolean).join(' ').trim() || pending.phone;
    const sessionString = String((pending.client.session as StringSession).save() || '');
    if (!sessionString) {
      throw new Error('Impossible de sauvegarder la session Telegram MTProto.');
    }

    const oldActive = activePersonalClients.get(params.ownerId);
    if (oldActive) {
      await safeDisconnect(oldActive.client);
    }
    activePersonalClients.set(params.ownerId, {
      client: pending.client,
      apiId: pending.apiId,
      apiHash: pending.apiHash,
      sessionString,
    });
    pendingMtprotoLogins.delete(params.ownerId);

    return {
      status: 'connected',
      sessionString,
      username,
      phone: pending.phone,
      apiId: pending.apiId,
      apiHash: pending.apiHash,
    };
  } catch (err) {
    throw new Error(formatMtprotoError(err));
  }
}

async function getOrConnectPersonalClient(params: {
  ownerId: number;
  apiId: number;
  apiHash: string;
  sessionString: string;
}): Promise<TelegramClient> {
  const existing = activePersonalClients.get(params.ownerId);
  if (
    existing &&
    existing.apiId === params.apiId &&
    existing.apiHash === params.apiHash &&
    existing.sessionString === params.sessionString
  ) {
    if (!existing.client.connected) {
      await existing.client.connect();
    }
    return existing.client;
  }

  if (existing) {
    activePersonalClients.delete(params.ownerId);
    await safeDisconnect(existing.client);
  }

  const client = new TelegramClient(
    new StringSession(params.sessionString),
    params.apiId,
    params.apiHash,
    {
      connectionRetries: 3,
      baseLogger: createQuietLogger(),
    }
  );
  await client.connect();
  const authorized = await client.isUserAuthorized();
  if (!authorized) {
    await safeDisconnect(client);
    throw new Error(
      'Session Telegram personnelle expirée ou révoquée. Reconnectez votre compte dans Configuration.'
    );
  }

  activePersonalClients.set(params.ownerId, {
    client,
    apiId: params.apiId,
    apiHash: params.apiHash,
    sessionString: params.sessionString,
  });
  return client;
}

export async function listPersonalTelegramDialogs(params: {
  ownerId: number;
  apiId: number;
  apiHash: string;
  sessionString: string;
}): Promise<TelegramPersonalDialog[]> {
  try {
    const client = await getOrConnectPersonalClient(params);
    const dialogs = await client.getDialogs({ limit: 80 });
    const out: TelegramPersonalDialog[] = [];

    for (const d of dialogs) {
      if (!d.isChannel && !d.isGroup) continue;
      const entity = d.entity as { id?: unknown; username?: string; title?: string } | undefined;
      const username = entity?.username ? `@${String(entity.username)}` : null;
      const rawId = d.id !== undefined ? String(d.id) : entity?.id !== undefined ? String(entity.id) : '';
      if (!rawId) continue;

      out.push({
        id: rawId,
        title: String(d.title || entity?.title || username || rawId),
        username,
        is_channel: Boolean(d.isChannel),
      });
    }

    return out;
  } catch (err) {
    throw new Error(formatMtprotoError(err));
  }
}

export interface FetchedPersonalChannelMessage {
  externalMessageId: number;
  text: string;
  dateIso: string;
  mediaKind: TelegramMediaKind;
  imageBuffer: Buffer | null;
  imageMimeType?: string;
  imageExt?: string;
}

function messageHasDownloadableImage(msg: Api.Message): boolean {
  if (!msg.media) return false;
  if (msg.media instanceof Api.MessageMediaPhoto) return true;
  if (msg.media instanceof Api.MessageMediaDocument && msg.media.document instanceof Api.Document) {
    const mime = String(msg.media.document.mimeType || '').toLowerCase();
    return mime.startsWith('image/');
  }
  return false;
}

export async function fetchPersonalTelegramChannelMessages(params: {
  ownerId: number;
  apiId: number;
  apiHash: string;
  sessionString: string;
  channelIdentifier: string;
  minExternalMessageId?: number;
  limit?: number;
  downloadImages?: boolean;
}): Promise<FetchedPersonalChannelMessage[]> {
  try {
    const client = await getOrConnectPersonalClient({
      ownerId: params.ownerId,
      apiId: params.apiId,
      apiHash: params.apiHash,
      sessionString: params.sessionString,
    });

    const target = params.channelIdentifier.trim();
    let entity: unknown = target;

    // Numeric IDs (-100... or positive channel id) may need dialog lookup so accessHash is cached
    if (/^-?\d{5,20}$/.test(target)) {
      try {
        entity = await client.getInputEntity(target);
      } catch {
        const dialogs = await client.getDialogs({ limit: 100 });
        const normalizedNum = target.replace(/^-100/, '');
        const found = dialogs.find((d) => {
          const dStr = d.id ? String(d.id) : '';
          return dStr === target || dStr.replace(/^-100/, '') === normalizedNum;
        });
        if (!found?.inputEntity) {
          throw new Error(`Canal ${target} introuvable dans vos abonnements Telegram.`);
        }
        entity = found.inputEntity;
      }
    }

    const rawMsgs = await client.getMessages(entity as string, {
      limit: params.limit ?? 15,
      minId: params.minExternalMessageId && params.minExternalMessageId > 0 ? params.minExternalMessageId : undefined,
    });

    const ordered = [...rawMsgs].sort((a, b) => Number(a.id) - Number(b.id));
    const results: FetchedPersonalChannelMessage[] = [];

    for (const msg of ordered) {
      if (!(msg instanceof Api.Message)) continue;
      const extId = Number(msg.id || 0);
      if (extId <= 0) continue;

      const text = String(msg.message || '').trim();
      const hasImgMedia = messageHasDownloadableImage(msg);
      if (!text && !hasImgMedia) continue;

      let imageBuffer: Buffer | null = null;
      let imageMimeType: string | undefined;
      let imageExt: string | undefined;

      if (hasImgMedia && params.downloadImages !== false) {
        try {
          const downloaded = await client.downloadMedia(msg, {});
          if (Buffer.isBuffer(downloaded) && downloaded.length > 0 && downloaded.length <= MAX_TELEGRAM_IMAGE_BYTES) {
            const detected = detectImageBufferType(downloaded);
            if (detected) {
              imageBuffer = downloaded;
              imageMimeType = detected.mime;
              imageExt = detected.ext;
            }
          }
        } catch {
          // If media download fails on a single message, keep text if present
        }
      }

      if (!text && !imageBuffer && !hasImgMedia) continue;

      const mediaKind: TelegramMediaKind =
        hasImgMedia && text ? 'image+text' : hasImgMedia ? 'image' : 'text';
      const dateIso =
        typeof msg.date === 'number' && msg.date > 0
          ? new Date(msg.date * 1000).toISOString()
          : new Date().toISOString();

      results.push({
        externalMessageId: extId,
        text,
        dateIso,
        mediaKind,
        imageBuffer,
        imageMimeType,
        imageExt,
      });
    }

    return results;
  } catch (err) {
    throw new Error(formatMtprotoError(err));
  }
}
