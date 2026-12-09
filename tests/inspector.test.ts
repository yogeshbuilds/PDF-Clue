import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleInspectCommand } from '../src/cli/commands.js';
import { inspectPdf } from '../src/core/inspector.js';
import { PdfJsAdapter } from '../src/pdf/adapter.js';
import type { PdfAdapter, PdfInspectionResult } from '../src/types.js';
import {
  buildUnsupportedEncryptionPdf,
  createFixtureDir,
  writePdfFixture,
  writeRawFixture,
} from './helpers/pdf-fixtures.js';

describe('inspectPdf (unit with mock adapter)', () => {
  it('returns an actionable report when file path is empty', async () => {
    const mockAdapter: PdfAdapter = {
      inspect: async () => {
        throw new Error('Should not be called');
      },
      verifyPassword: async () => ({ status: 'error', matched: false }),
    };

    const report = await inspectPdf('   ', mockAdapter);
    expect(report.result.isValidPdf).toBe(false);
    expect(report.result.errorCode).toBe('FILE_NOT_FOUND');
    expect(report.canAttemptRecovery).toBe(false);
  });

  it('marks password-protected PDFs as eligible for recovery', async () => {
    const mockResult: PdfInspectionResult = {
      filePath: '/tmp/protected.pdf',
      fileName: 'protected.pdf',
      fileSizeBytes: 2048,
      isValidPdf: true,
      pdfVersion: '1.7',
      isEncrypted: true,
      requiresPassword: true,
      encryptionStatus: 'password-protected',
      encryptionDetails: 'Standard Security Handler (V4, R4)',
    };
    const mockAdapter: PdfAdapter = {
      inspect: async () => mockResult,
      verifyPassword: async () => ({ status: 'invalid', matched: false }),
    };

    const report = await inspectPdf('/tmp/protected.pdf', mockAdapter);
    expect(report.canAttemptRecovery).toBe(true);
    expect(report.summary).toContain('password-protected');
    expect(report.recommendations.length).toBeGreaterThan(0);
  });
});

describe('PdfJsAdapter & inspectPdf (integration with self-generated fixtures)', () => {
  let dir = '';
  let cleanup: () => Promise<void>;
  const adapter = new PdfJsAdapter();

  let plainPdfPath = '';
  let protectedPdfPath = '';
  let ownerOnlyPdfPath = '';
  let nonPdfPath = '';
  let corruptedPdfPath = '';
  let unsupportedEncPdfPath = '';

  beforeAll(async () => {
    const fixture = await createFixtureDir();
    dir = fixture.dir;
    cleanup = fixture.cleanup;

    plainPdfPath = await writePdfFixture(dir, 'plain.pdf', {
      pages: 2,
      title: 'Sample Document',
      author: 'Test Suite',
    });
    protectedPdfPath = await writePdfFixture(dir, 'protected.pdf', {
      userPassword: 'clue42',
      ownerPassword: 'owner-secret',
      title: 'Protected Document',
    });
    ownerOnlyPdfPath = await writePdfFixture(dir, 'owner-only.pdf', {
      ownerPassword: 'owner-secret',
    });
    nonPdfPath = await writeRawFixture(dir, 'notes.txt', 'This is plain text, not a PDF.');
    corruptedPdfPath = await writeRawFixture(
      dir,
      'corrupted.pdf',
      '%PDF-1.5\n1 0 obj\n<< /Broken \n%%EOF',
    );
    unsupportedEncPdfPath = await writeRawFixture(
      dir,
      'unsupported.pdf',
      buildUnsupportedEncryptionPdf(),
    );
  });

  afterAll(async () => {
    await cleanup();
  });

  it('inspects a valid unencrypted PDF and extracts metadata', async () => {
    const report = await inspectPdf(plainPdfPath, adapter);
    expect(report.canAttemptRecovery).toBe(false);
    expect(report.result.isValidPdf).toBe(true);
    expect(report.result.isEncrypted).toBe(false);
    expect(report.result.requiresPassword).toBe(false);
    expect(report.result.encryptionStatus).toBe('none');
    expect(report.result.pageCount).toBe(2);
    expect(report.result.pdfVersion).toBe('1.3');
    expect(report.result.metadata?.title).toBe('Sample Document');
    expect(report.result.metadata?.author).toBe('Test Suite');
  });

  it('detects password-protected PDFs', async () => {
    const report = await inspectPdf(protectedPdfPath, adapter);
    expect(report.canAttemptRecovery).toBe(true);
    expect(report.result.isValidPdf).toBe(true);
    expect(report.result.isEncrypted).toBe(true);
    expect(report.result.requiresPassword).toBe(true);
    expect(report.result.encryptionStatus).toBe('password-protected');
    expect(report.result.pdfVersion).toBe('1.3');
    expect(report.result.encryptionDetails).toContain('Standard Security Handler');
  });

  it('distinguishes owner-password-only PDFs from user-password-protected PDFs', async () => {
    const report = await inspectPdf(ownerOnlyPdfPath, adapter);
    expect(report.canAttemptRecovery).toBe(false);
    expect(report.result.isValidPdf).toBe(true);
    expect(report.result.isEncrypted).toBe(true);
    expect(report.result.requiresPassword).toBe(false);
    expect(report.result.encryptionStatus).toBe('owner-protected');
  });

  it('reports missing files cleanly', async () => {
    const report = await inspectPdf(join(dir, 'does-not-exist.pdf'), adapter);
    expect(report.canAttemptRecovery).toBe(false);
    expect(report.result.isValidPdf).toBe(false);
    expect(report.result.errorCode).toBe('FILE_NOT_FOUND');
  });

  it('reports directory paths cleanly', async () => {
    const report = await inspectPdf(dir, adapter);
    expect(report.canAttemptRecovery).toBe(false);
    expect(report.result.isValidPdf).toBe(false);
    expect(report.result.errorCode).toBe('NOT_A_FILE');
  });

  it('rejects non-PDF files', async () => {
    const report = await inspectPdf(nonPdfPath, adapter);
    expect(report.canAttemptRecovery).toBe(false);
    expect(report.result.isValidPdf).toBe(false);
    expect(report.result.errorCode).toBe('INVALID_PDF');
  });

  it('rejects corrupted PDF files', async () => {
    const report = await inspectPdf(corruptedPdfPath, adapter);
    expect(report.canAttemptRecovery).toBe(false);
    expect(report.result.isValidPdf).toBe(false);
    expect(report.result.errorCode).toBe('INVALID_PDF');
  });

  it('handles unsupported encryption formats gracefully', async () => {
    const report = await inspectPdf(unsupportedEncPdfPath, adapter);
    expect(report.canAttemptRecovery).toBe(false);
    expect(report.result.isValidPdf).toBe(true);
    expect(report.result.isEncrypted).toBe(true);
    expect(report.result.encryptionStatus).toBe('unsupported');
    expect(report.result.errorCode).toBe('UNSUPPORTED_ENCRYPTION');
    expect(report.result.encryptionDetails).toContain('Adobe.PubSec');
  });

  it('verifies passwords through the adapter', async () => {
    const wrong = await adapter.verifyPassword(protectedPdfPath, 'wrong-pass');
    expect(wrong.status).toBe('invalid');
    expect(wrong.matched).toBe(false);

    const right = await adapter.verifyPassword(protectedPdfPath, 'clue42');
    expect(right.status).toBe('valid');
    expect(right.matched).toBe(true);

    const unencrypted = await adapter.verifyPassword(plainPdfPath, 'anything');
    expect(unencrypted.status).toBe('not-encrypted');
    expect(unencrypted.matched).toBe(false);
  });

  it('returns proper CLI exit codes and JSON output', async () => {
    const stdoutLines: string[] = [];
    const stderrLines: string[] = [];
    const io = {
      stdout: (msg: string) => stdoutLines.push(msg),
      stderr: (msg: string) => stderrLines.push(msg),
    };

    const okCode = await handleInspectCommand(protectedPdfPath, { json: true }, { adapter, io });
    expect(okCode).toBe(0);
    expect(stderrLines).toHaveLength(0);
    const parsed = JSON.parse(stdoutLines[0] ?? '{}');
    expect(parsed.result.encryptionStatus).toBe('password-protected');

    const failCode = await handleInspectCommand(unsupportedEncPdfPath, {}, { adapter, io });
    expect(failCode).toBe(1);
    expect(stderrLines.length).toBeGreaterThan(0);
  });
});
