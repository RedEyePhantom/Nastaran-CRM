import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {AuthStore} from './authStore.ts';
import {
  createFullDatabaseBackup,
  restoreFullDatabaseBackup,
  runDatabaseConsistencyChecks,
  verifyBackupIntegrity,
  type DatabaseBackupBundle,
  type DatabaseConsistencyReport,
} from './backupService.ts';
import type {PgDatabaseHandle} from './pgClient.ts';

interface EncryptedBackupEnvelope {
  format: 'nastaran-encrypted-backup-v1';
  alg: 'aes-256-gcm';
  ivBase64: string;
  tagBase64: string;
  ciphertextBase64: string;
}

const BACKUP_FILE_NAME_PATTERN =
  /^nastaran-backup-[A-Za-z0-9._-]+\.json(?:\.enc)?(?:\.sha256)?$/;

function deriveAesKey(encryptionKey: string): Buffer {
  const trimmed = encryptionKey.trim();
  if (trimmed.length < 16) {
    throw new Error(
      'BACKUP_ENCRYPTION_KEY must be at least 16 characters when specified.',
    );
  }
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

export function encryptBackupBuffer(
  plaintext: Buffer,
  encryptionKey: string,
): Buffer {
  const key = deriveAesKey(encryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const envelope: EncryptedBackupEnvelope = {
    format: 'nastaran-encrypted-backup-v1',
    alg: 'aes-256-gcm',
    ivBase64: iv.toString('base64'),
    tagBase64: authTag.toString('base64'),
    ciphertextBase64: ciphertext.toString('base64'),
  };
  return Buffer.from(JSON.stringify(envelope), 'utf8');
}

export function decryptBackupBuffer(
  encryptedRaw: Buffer,
  encryptionKey: string,
): Buffer {
  const parsed = JSON.parse(
    encryptedRaw.toString('utf8'),
  ) as Partial<EncryptedBackupEnvelope>;

  if (
    parsed.format !== 'nastaran-encrypted-backup-v1' ||
    parsed.alg !== 'aes-256-gcm' ||
    !parsed.ivBase64 ||
    !parsed.tagBase64 ||
    !parsed.ciphertextBase64
  ) {
    throw new Error('Malformed encrypted backup envelope.');
  }

  const key = deriveAesKey(encryptionKey);
  const iv = Buffer.from(parsed.ivBase64, 'base64');
  const tag = Buffer.from(parsed.tagBase64, 'base64');
  const ciphertext = Buffer.from(parsed.ciphertextBase64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function resolveSafeBackupPath(
  backupDir: string,
  candidatePath: string,
  allowExternalPath = false,
): string {
  const resolvedBase = path.resolve(backupDir);
  const resolvedCandidate = path.isAbsolute(candidatePath)
    ? path.resolve(candidatePath)
    : path.resolve(resolvedBase, candidatePath);

  if (!allowExternalPath) {
    const baseWithSep = resolvedBase.endsWith(path.sep)
      ? resolvedBase
      : `${resolvedBase}${path.sep}`;
    if (
      resolvedCandidate !== resolvedBase &&
      !resolvedCandidate.startsWith(baseWithSep)
    ) {
      throw new Error(
        'Backup file path escapes configured BACKUP_DIR. Pass --allow-external-path to override intentionally.',
      );
    }
  }
  return resolvedCandidate;
}

export async function pruneExpiredBackups(
  backupDir: string,
  retentionDays: number,
  nowMs: number = Date.now(),
): Promise<string[]> {
  const resolvedDir = path.resolve(backupDir);
  await fs.mkdir(resolvedDir, {recursive: true});

  const cutoffMs = nowMs - retentionDays * 24 * 60 * 60 * 1000;
  const entries = await fs.readdir(resolvedDir, {withFileTypes: true});
  const deletedFiles: string[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !BACKUP_FILE_NAME_PATTERN.test(entry.name)) {
      continue;
    }
    const targetPath = resolveSafeBackupPath(resolvedDir, entry.name, false);
    const stat = await fs.stat(targetPath);
    if (stat.mtimeMs < cutoffMs) {
      await fs.unlink(targetPath);
      deletedFiles.push(entry.name);
    }
  }

  return deletedFiles.sort();
}

export interface BackupJobResult {
  filePath: string;
  checksumFilePath: string;
  fileSha256: string;
  bundleChecksumSha256: string;
  encrypted: boolean;
  bytesWritten: number;
  prunedFiles: string[];
  rowCounts: DatabaseBackupBundle['rowCounts'];
}

export async function executeBackupJob(input: {
  pgDb: PgDatabaseHandle;
  authStore: AuthStore;
  backupDir: string;
  retentionDays: number;
  encryptionKey?: string | null;
}): Promise<BackupJobResult> {
  const resolvedDir = path.resolve(input.backupDir);
  await fs.mkdir(resolvedDir, {recursive: true});

  const bundle = await createFullDatabaseBackup(input.pgDb, input.authStore);
  const integrity = verifyBackupIntegrity(bundle);
  if (!integrity.valid) {
    throw new Error(integrity.reason || 'Generated backup failed self-check.');
  }

  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '_')
    .replace('Z', '');
  const encryptionKey = input.encryptionKey?.trim() || '';
  const encrypted = encryptionKey.length > 0;
  const filename = encrypted
    ? `nastaran-backup-${stamp}.json.enc`
    : `nastaran-backup-${stamp}.json`;

  const filePath = resolveSafeBackupPath(resolvedDir, filename, false);
  const checksumFilePath = `${filePath}.sha256`;

  const plainBuffer = Buffer.from(JSON.stringify(bundle, null, 2), 'utf8');
  const outputBuffer = encrypted
    ? encryptBackupBuffer(plainBuffer, encryptionKey)
    : plainBuffer;

  const fileSha256 = crypto
    .createHash('sha256')
    .update(outputBuffer)
    .digest('hex');

  await fs.writeFile(filePath, outputBuffer, {mode: 0o600});
  await fs.writeFile(
    checksumFilePath,
    `${fileSha256}  ${path.basename(filePath)}\n`,
    {encoding: 'utf8', mode: 0o600},
  );

  const prunedFiles = await pruneExpiredBackups(
    resolvedDir,
    input.retentionDays,
  );

  return {
    filePath,
    checksumFilePath,
    fileSha256,
    bundleChecksumSha256: bundle.checksumSha256,
    encrypted,
    bytesWritten: outputBuffer.byteLength,
    prunedFiles,
    rowCounts: bundle.rowCounts,
  };
}

export interface RestoreJobResult {
  filePath: string;
  encrypted: boolean;
  restoredAuthRows: number;
  restoredPgRows: number;
  consistency: DatabaseConsistencyReport;
}

export async function executeRestoreJob(input: {
  filePath: string;
  backupDir: string;
  allowExternalPath?: boolean;
  encryptionKey?: string | null;
  targetAuthStore: AuthStore;
  targetPgDb: PgDatabaseHandle;
}): Promise<RestoreJobResult> {
  const safePath = resolveSafeBackupPath(
    input.backupDir,
    input.filePath,
    Boolean(input.allowExternalPath),
  );
  const rawBytes = await fs.readFile(safePath);

  const checksumPath = `${safePath}.sha256`;
  try {
    const checksumContent = await fs.readFile(checksumPath, 'utf8');
    const expectedHash = checksumContent.trim().split(/\s+/)[0] ?? '';
    const actualHash = crypto
      .createHash('sha256')
      .update(rawBytes)
      .digest('hex');
    if (
      expectedHash.length !== actualHash.length ||
      !crypto.timingSafeEqual(
        Buffer.from(expectedHash, 'utf8'),
        Buffer.from(actualHash, 'utf8'),
      )
    ) {
      throw new Error('Backup artifact SHA-256 sidecar verification failed.');
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }

  const textPreview = rawBytes.toString('utf8');
  const isEncrypted =
    safePath.endsWith('.enc') ||
    textPreview.includes('"nastaran-encrypted-backup-v1"');

  let jsonText = textPreview;
  if (isEncrypted) {
    const key = input.encryptionKey?.trim() || '';
    if (!key) {
      throw new Error(
        'Encrypted backup requires BACKUP_ENCRYPTION_KEY to decrypt.',
      );
    }
    jsonText = decryptBackupBuffer(rawBytes, key).toString('utf8');
  }

  const bundle = JSON.parse(jsonText) as DatabaseBackupBundle;
  const restored = await restoreFullDatabaseBackup(
    bundle,
    input.targetAuthStore,
    input.targetPgDb,
  );
  const consistency = await runDatabaseConsistencyChecks(
    input.targetAuthStore,
    input.targetPgDb,
  );

  if (!consistency.ok) {
    const failedNames = consistency.checks
      .filter((c) => !c.passed)
      .map((c) => c.name)
      .join(', ');
    throw new Error(`Post-restore consistency checks failed: ${failedNames}`);
  }

  return {
    filePath: safePath,
    encrypted: isEncrypted,
    restoredAuthRows: restored.restoredAuthRows,
    restoredPgRows: restored.restoredPgRows,
    consistency,
  };
}
