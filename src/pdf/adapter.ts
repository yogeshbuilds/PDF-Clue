import { readFile, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { getDocument, InvalidPDFException, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PasswordVerificationResult, PdfAdapter, PdfInspectionResult } from '../types.js';

function isPasswordException(err: unknown): boolean {
  return err instanceof Error && err.name === 'PasswordException';
}

interface RawEncryptionInfo {
  hasEncryptDict: boolean;
  filter?: string;
  version?: number;
  revision?: number;
  details?: string;
}

function extractPdfHeaderVersion(buffer: Buffer): string | null {
  const headerSlice = buffer.subarray(0, 1024).toString('latin1');
  const match = headerSlice.match(/%PDF-(\d+\.\d+)/);
  return match?.[1] ?? null;
}

function extractEncryptDictionarySlice(text: string): string | null {
  const refMatch = text.match(/\/Encrypt\s+(\d+)\s+(\d+)\s+R/);
  if (refMatch?.[1] && refMatch[2]) {
    const objPattern = new RegExp(
      `\\b${refMatch[1]}\\s+${refMatch[2]}\\s+obj\\b([\\s\\S]*?)\\bendobj\\b`,
    );
    const objMatch = text.match(objPattern);
    if (objMatch?.[1]) {
      return objMatch[1];
    }
  }

  const inlineMatch = text.match(/\/Encrypt\s*<<([\s\S]*?)>>/);
  if (inlineMatch?.[1]) {
    return inlineMatch[1];
  }

  return null;
}

function extractRawEncryptionInfo(buffer: Buffer): RawEncryptionInfo {
  const text = buffer.toString('latin1');
  const hasEncryptRef = /\/Encrypt\b/.test(text);
  if (!hasEncryptRef) {
    return { hasEncryptDict: false };
  }

  const dictSlice = extractEncryptDictionarySlice(text);
  if (!dictSlice) {
    return { hasEncryptDict: true };
  }

  const filterMatch = dictSlice.match(/\/Filter\s*\/([A-Za-z0-9._-]+)/);
  const versionMatch = dictSlice.match(/\/V\s+(\d+)/);
  const revisionMatch = dictSlice.match(/\/R\s+(\d+)/);

  const filter = filterMatch?.[1];
  const version = versionMatch?.[1] ? Number.parseInt(versionMatch[1], 10) : undefined;
  const revision = revisionMatch?.[1] ? Number.parseInt(revisionMatch[1], 10) : undefined;

  const parts: string[] = [];
  if (filter) {
    parts.push(filter === 'Standard' ? 'Standard Security Handler' : `Security Handler: ${filter}`);
  }
  if (version !== undefined || revision !== undefined) {
    const vr = [
      version !== undefined ? `V${version}` : null,
      revision !== undefined ? `R${revision}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    parts.push(`(${vr})`);
  }

  const info: RawEncryptionInfo = {
    hasEncryptDict: true,
  };
  if (filter !== undefined) {
    info.filter = filter;
  }
  if (version !== undefined) {
    info.version = version;
  }
  if (revision !== undefined) {
    info.revision = revision;
  }
  if (parts.length > 0) {
    info.details = parts.join(' ');
  }
  return info;
}

function isUnsupportedEncryptionError(err: unknown, rawEncrypt: RawEncryptionInfo): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  if (
    msg.includes('unknown encryption') ||
    msg.includes('unsupported encryption') ||
    msg.includes('security handler') ||
    msg.includes('crypt')
  ) {
    return true;
  }
  if (rawEncrypt.hasEncryptDict && rawEncrypt.filter && rawEncrypt.filter !== 'Standard') {
    return true;
  }
  return false;
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export class PdfJsAdapter implements PdfAdapter {
  async inspect(filePath: string): Promise<PdfInspectionResult> {
    const resolvedPath = resolve(filePath);
    const fileName = basename(resolvedPath);

    let fileSizeBytes = 0;
    try {
      const stats = await stat(resolvedPath);
      if (!stats.isFile()) {
        return {
          filePath: resolvedPath,
          fileName,
          fileSizeBytes: 0,
          isValidPdf: false,
          pdfVersion: null,
          isEncrypted: false,
          requiresPassword: false,
          encryptionStatus: 'unknown',
          errorCode: 'NOT_A_FILE',
          error: `Path is not a regular file: ${resolvedPath}`,
        };
      }
      fileSizeBytes = stats.size;
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code === 'ENOENT') {
        return {
          filePath: resolvedPath,
          fileName,
          fileSizeBytes: 0,
          isValidPdf: false,
          pdfVersion: null,
          isEncrypted: false,
          requiresPassword: false,
          encryptionStatus: 'unknown',
          errorCode: 'FILE_NOT_FOUND',
          error: `File not found: ${resolvedPath}`,
        };
      }
      return {
        filePath: resolvedPath,
        fileName,
        fileSizeBytes: 0,
        isValidPdf: false,
        pdfVersion: null,
        isEncrypted: false,
        requiresPassword: false,
        encryptionStatus: 'unknown',
        errorCode: 'READ_ERROR',
        error: `Unable to access file: ${nodeErr.message}`,
      };
    }

    let buffer: Buffer;
    try {
      buffer = await readFile(resolvedPath);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        filePath: resolvedPath,
        fileName,
        fileSizeBytes,
        isValidPdf: false,
        pdfVersion: null,
        isEncrypted: false,
        requiresPassword: false,
        encryptionStatus: 'unknown',
        errorCode: 'READ_ERROR',
        error: `Failed to read file: ${message}`,
      };
    }

    const headerVersion = extractPdfHeaderVersion(buffer);
    if (buffer.length === 0 || headerVersion === null) {
      return {
        filePath: resolvedPath,
        fileName,
        fileSizeBytes,
        isValidPdf: false,
        pdfVersion: null,
        isEncrypted: false,
        requiresPassword: false,
        encryptionStatus: 'unknown',
        errorCode: 'INVALID_PDF',
        error: 'File does not contain a valid %PDF- header.',
      };
    }

    const rawEncrypt = extractRawEncryptionInfo(buffer);

    const loadingTask = getDocument({
      data: new Uint8Array(buffer),
      verbosity: VerbosityLevel.ERRORS,
    });

    try {
      const pdfDoc = await loadingTask.promise;
      try {
        const meta = await pdfDoc.getMetadata();
        const info = (meta.info ?? {}) as Record<string, unknown>;
        const pdfVersion = asNonEmptyString(info['PDFFormatVersion']) ?? headerVersion;
        const encryptFilter = asNonEmptyString(info['EncryptFilterName']);

        const metadata: NonNullable<PdfInspectionResult['metadata']> = {};
        const title = asNonEmptyString(info['Title']);
        const author = asNonEmptyString(info['Author']);
        const creator = asNonEmptyString(info['Creator']);
        const producer = asNonEmptyString(info['Producer']);
        if (title !== undefined) metadata.title = title;
        if (author !== undefined) metadata.author = author;
        if (creator !== undefined) metadata.creator = creator;
        if (producer !== undefined) metadata.producer = producer;

        const isOwnerProtected = Boolean(encryptFilter);

        const result: PdfInspectionResult = {
          filePath: resolvedPath,
          fileName,
          fileSizeBytes,
          isValidPdf: true,
          pdfVersion,
          isEncrypted: isOwnerProtected,
          requiresPassword: false,
          encryptionStatus: isOwnerProtected ? 'owner-protected' : 'none',
          pageCount: pdfDoc.numPages,
        };

        if (Object.keys(metadata).length > 0) {
          result.metadata = metadata;
        }
        if (isOwnerProtected) {
          result.encryptionDetails =
            rawEncrypt.details ?? `Encrypted with ${encryptFilter} (no user open password)`;
        }

        return result;
      } finally {
        await pdfDoc.destroy().catch(() => undefined);
      }
    } catch (err) {
      if (isPasswordException(err)) {
        const result: PdfInspectionResult = {
          filePath: resolvedPath,
          fileName,
          fileSizeBytes,
          isValidPdf: true,
          pdfVersion: headerVersion,
          isEncrypted: true,
          requiresPassword: true,
          encryptionStatus: 'password-protected',
          encryptionDetails: rawEncrypt.details ?? 'Standard password protection',
        };
        return result;
      }

      if (isUnsupportedEncryptionError(err, rawEncrypt)) {
        const reason = err instanceof Error ? err.message : String(err);
        const result: PdfInspectionResult = {
          filePath: resolvedPath,
          fileName,
          fileSizeBytes,
          isValidPdf: true,
          pdfVersion: headerVersion,
          isEncrypted: true,
          requiresPassword: false,
          encryptionStatus: 'unsupported',
          errorCode: 'UNSUPPORTED_ENCRYPTION',
          error: `Unsupported PDF encryption format: ${reason}`,
        };
        if (rawEncrypt.details !== undefined) {
          result.encryptionDetails = rawEncrypt.details;
        }
        return result;
      }

      if (
        err instanceof InvalidPDFException ||
        (err instanceof Error && err.name === 'InvalidPDFException')
      ) {
        return {
          filePath: resolvedPath,
          fileName,
          fileSizeBytes,
          isValidPdf: false,
          pdfVersion: headerVersion,
          isEncrypted: false,
          requiresPassword: false,
          encryptionStatus: 'unknown',
          errorCode: 'INVALID_PDF',
          error: `Invalid or corrupted PDF structure: ${err.message}`,
        };
      }

      const message = err instanceof Error ? err.message : String(err);
      return {
        filePath: resolvedPath,
        fileName,
        fileSizeBytes,
        isValidPdf: false,
        pdfVersion: headerVersion,
        isEncrypted: false,
        requiresPassword: false,
        encryptionStatus: 'unknown',
        errorCode: 'INVALID_PDF',
        error: `Failed to parse PDF: ${message}`,
      };
    } finally {
      await loadingTask.destroy().catch(() => undefined);
    }
  }

  async verifyPassword(filePath: string, password: string): Promise<PasswordVerificationResult> {
    const resolvedPath = resolve(filePath);
    let buffer: Buffer;
    try {
      buffer = await readFile(resolvedPath);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: 'error',
        matched: false,
        error: `Failed to read PDF: ${message}`,
      };
    }

    const rawEncrypt = extractRawEncryptionInfo(buffer);
    const loadingTask = getDocument({
      data: new Uint8Array(buffer),
      password,
      verbosity: VerbosityLevel.ERRORS,
    });

    try {
      const pdfDoc = await loadingTask.promise;
      try {
        const meta = await pdfDoc.getMetadata();
        const info = (meta.info ?? {}) as Record<string, unknown>;
        const encryptFilter = asNonEmptyString(info['EncryptFilterName']);
        if (!encryptFilter && !rawEncrypt.hasEncryptDict) {
          return {
            status: 'not-encrypted',
            matched: false,
          };
        }
        return {
          status: 'valid',
          matched: true,
        };
      } finally {
        await pdfDoc.destroy().catch(() => undefined);
      }
    } catch (err) {
      if (isPasswordException(err)) {
        return {
          status: 'invalid',
          matched: false,
        };
      }

      if (isUnsupportedEncryptionError(err, rawEncrypt)) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          status: 'unsupported',
          matched: false,
          error: `Unsupported PDF encryption format: ${message}`,
        };
      }

      const message = err instanceof Error ? err.message : String(err);
      return {
        status: 'error',
        matched: false,
        error: message,
      };
    } finally {
      await loadingTask.destroy().catch(() => undefined);
    }
  }
}

export function createPdfAdapter(): PdfAdapter {
  return new PdfJsAdapter();
}
