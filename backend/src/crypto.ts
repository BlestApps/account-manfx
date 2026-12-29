import crypto from 'crypto';

// Ephemeral fallback keys if env vars are not configured (never hardcoded literal secrets)
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_CREDENTIAL_KEY = crypto.randomBytes(32);
let persistentFallbackCredentialKey: Buffer | null = null;

export function setFallbackCredentialKey(key: Buffer): void {
  if (Buffer.isBuffer(key) && key.length === 32) {
    persistentFallbackCredentialKey = key;
  }
}

function getCredentialKey(): Buffer {
  const raw = process.env.MT5_CREDENTIAL_KEY;
  if (raw && raw.trim().length > 0) {
    return crypto.createHash('sha256').update(raw.trim()).digest();
  }
  return persistentFallbackCredentialKey || EPHEMERAL_CREDENTIAL_KEY;
}

export function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SESSION_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function encryptCredential(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getCredentialKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptCredential(payload: string): string | null {
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getCredentialKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function generateOpaqueToken(prefix = 'am'): { token: string; tokenHash: string; prefixStr: string } {
  const randomPart = crypto.randomBytes(24).toString('hex');
  const token = `${prefix}_${randomPart}`;
  const tokenHash = hashToken(token);
  const prefixStr = `${token.slice(0, 10)}••••`;
  return { token, tokenHash, prefixStr };
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(token).digest('hex');
}

export function hashBridgeToken(token: string): string {
  // Bridge tokens are verified against SHA-256 hash so MT5 EAs survive server restarts cleanly
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function encryptBridgeToken(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  const key = crypto
    .createHash('sha256')
    .update('bridge-token-enc:')
    .update(getCredentialKey())
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptBridgeToken(payload: string | null | undefined): string | null {
  if (!payload) return null;
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return null;
    const key = crypto
      .createHash('sha256')
      .update('bridge-token-enc:')
      .update(getCredentialKey())
      .digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export interface PassphraseEncryptedVault {
  algorithm: 'scrypt-aes-256-gcm';
  saltHex: string;
  ivHex: string;
  tagHex: string;
  ciphertextHex: string;
}

export function encryptWithPassphrase(plaintext: string, passphrase: string): PassphraseEncryptedVault {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    algorithm: 'scrypt-aes-256-gcm',
    saltHex: salt.toString('hex'),
    ivHex: iv.toString('hex'),
    tagHex: tag.toString('hex'),
    ciphertextHex: encrypted.toString('hex'),
  };
}

export function decryptWithPassphrase(
  vault: Partial<PassphraseEncryptedVault> | null | undefined,
  passphrase: string
): string | null {
  try {
    if (!vault || vault.algorithm !== 'scrypt-aes-256-gcm') return null;
    if (!vault.saltHex || !vault.ivHex || !vault.tagHex || !vault.ciphertextHex) return null;
    if (!passphrase) return null;
    const salt = Buffer.from(vault.saltHex, 'hex');
    const iv = Buffer.from(vault.ivHex, 'hex');
    const tag = Buffer.from(vault.tagHex, 'hex');
    const ciphertext = Buffer.from(vault.ciphertextHex, 'hex');
    if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) return null;
    const key = crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}
