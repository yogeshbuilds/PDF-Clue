export type EncryptionStatus =
  'none' | 'password-protected' | 'owner-protected' | 'unsupported' | 'unknown';

export type PdfInspectionErrorCode =
  'FILE_NOT_FOUND' | 'NOT_A_FILE' | 'INVALID_PDF' | 'UNSUPPORTED_ENCRYPTION' | 'READ_ERROR';

export interface PdfInspectionResult {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  isValidPdf: boolean;
  pdfVersion: string | null;
  isEncrypted: boolean;
  requiresPassword: boolean;
  encryptionStatus: EncryptionStatus;
  encryptionDetails?: string;
  pageCount?: number;
  metadata?: {
    title?: string;
    author?: string;
    creator?: string;
    producer?: string;
  };
  errorCode?: PdfInspectionErrorCode;
  error?: string;
}

export type PasswordVerifyStatus = 'valid' | 'invalid' | 'not-encrypted' | 'unsupported' | 'error';

export interface PasswordVerificationResult {
  status: PasswordVerifyStatus;
  matched: boolean;
  error?: string;
}

export interface PdfAdapter {
  inspect(filePath: string): Promise<PdfInspectionResult>;
  verifyPassword(filePath: string, password: string): Promise<PasswordVerificationResult>;
}

export interface CharsetConfig {
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  special: boolean;
}

export interface ClueConfig {
  minLength: number;
  maxLength: number;
  charsets: CharsetConfig;
  prefix?: string;
  suffix?: string;
  fixedPositions?: Record<string, string>;
  requiredCharacters?: string[];
  excludedCharacters?: string[];
  customSpecialCharacters?: string;
  maxAttempts?: number;
}

export interface ValidationIssue {
  field: string;
  code: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface LengthCombinationEstimate {
  length: number;
  combinations: bigint;
}

export interface SearchSpaceEstimate {
  available: boolean;
  totalCombinations: bigint | null;
  byLength: LengthCombinationEstimate[];
  effectiveCharsetSize: number;
  safetyLimit: bigint;
  exceedsSafetyLimit: boolean;
  notes: string[];
  warnings: string[];
}

export type SessionState =
  'Created' | 'Ready' | 'Running' | 'Paused' | 'Completed' | 'Cancelled' | 'Failed';

export interface RecoverySession {
  id: string;
  pdfPath: string;
  state: SessionState;
  clues: ClueConfig;
  estimatedCombinations: string | null;
  attempts: number;
  maxAttempts: number;
  cursor?: string;
  found: boolean;
  recoveredPassword?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}
