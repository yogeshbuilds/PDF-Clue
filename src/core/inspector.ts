import { createPdfAdapter } from '../pdf/adapter.js';
import type { PdfAdapter, PdfInspectionResult } from '../types.js';

export interface InspectionReport {
  result: PdfInspectionResult;
  canAttemptRecovery: boolean;
  summary: string;
  recommendations: string[];
}

export async function inspectPdf(
  filePath: string,
  adapter: PdfAdapter = createPdfAdapter(),
): Promise<InspectionReport> {
  const trimmed = filePath.trim();
  if (trimmed.length === 0) {
    const emptyResult: PdfInspectionResult = {
      filePath: '',
      fileName: '',
      fileSizeBytes: 0,
      isValidPdf: false,
      pdfVersion: null,
      isEncrypted: false,
      requiresPassword: false,
      encryptionStatus: 'unknown',
      errorCode: 'FILE_NOT_FOUND',
      error: 'A PDF file path is required.',
    };
    return {
      result: emptyResult,
      canAttemptRecovery: false,
      summary: 'Inspection failed: no file path provided.',
      recommendations: ['Provide a valid path to a local PDF file.'],
    };
  }

  const result = await adapter.inspect(trimmed);

  if (!result.isValidPdf) {
    return {
      result,
      canAttemptRecovery: false,
      summary: result.error ?? 'File is not a valid PDF.',
      recommendations: ['Verify the file path points to an intact, local PDF document.'],
    };
  }

  if (result.encryptionStatus === 'unsupported') {
    return {
      result,
      canAttemptRecovery: false,
      summary: result.error ?? 'PDF uses an unsupported encryption format.',
      recommendations: [
        'This PDF uses an encryption scheme that is not supported by the current adapter.',
      ],
    };
  }

  if (result.encryptionStatus === 'password-protected') {
    return {
      result,
      canAttemptRecovery: true,
      summary: `PDF is valid (v${result.pdfVersion ?? 'unknown'}) and password-protected.`,
      recommendations: [
        'Create or validate password clues with "pdf-clue configure".',
        'Estimate combinations with "pdf-clue estimate --config <clues.json>" before starting recovery.',
      ],
    };
  }

  if (result.encryptionStatus === 'owner-protected') {
    return {
      result,
      canAttemptRecovery: false,
      summary: `PDF is valid (v${result.pdfVersion ?? 'unknown'}) with permissions restrictions only (no user open password required).`,
      recommendations: ['Document can be opened without a user password.'],
    };
  }

  return {
    result,
    canAttemptRecovery: false,
    summary: `PDF is valid (v${result.pdfVersion ?? 'unknown'}) and not password-protected.`,
    recommendations: ['No password recovery is needed for this document.'],
  };
}
