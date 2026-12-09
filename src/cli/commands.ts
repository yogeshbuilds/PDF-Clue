import { inspectPdf, type InspectionReport } from '../core/inspector.js';
import type { PdfAdapter } from '../types.js';

export interface InspectCommandOptions {
  json?: boolean;
}

export interface CliIo {
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}

const defaultIo: CliIo = {
  stdout: (message: string) => console.log(message),
  stderr: (message: string) => console.error(message),
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const unit = units[unitIndex] ?? 'GB';
  return `${value.toFixed(2)} ${unit} (${bytes.toLocaleString('en-US')} bytes)`;
}

export function formatInspectionReport(report: InspectionReport): string {
  const { result } = report;
  const lines: string[] = [];

  lines.push('PDF Inspection Report');
  lines.push('---------------------');
  lines.push(`File:        ${result.fileName || '(none)'}`);
  if (result.filePath) {
    lines.push(`Path:        ${result.filePath}`);
  }
  lines.push(`Size:        ${formatBytes(result.fileSizeBytes)}`);
  lines.push(`Valid PDF:   ${result.isValidPdf ? 'Yes' : 'No'}`);
  if (result.pdfVersion) {
    lines.push(`PDF Version: ${result.pdfVersion}`);
  }
  lines.push(`Encrypted:   ${result.isEncrypted ? 'Yes' : 'No'}`);
  lines.push(`Protection:  ${result.encryptionStatus}`);
  if (result.encryptionDetails) {
    lines.push(`Encryption:  ${result.encryptionDetails}`);
  }
  if (result.pageCount !== undefined) {
    lines.push(`Pages:       ${result.pageCount}`);
  }
  if (result.metadata) {
    if (result.metadata.title) lines.push(`Title:       ${result.metadata.title}`);
    if (result.metadata.author) lines.push(`Author:      ${result.metadata.author}`);
    if (result.metadata.creator) lines.push(`Creator:     ${result.metadata.creator}`);
    if (result.metadata.producer) lines.push(`Producer:    ${result.metadata.producer}`);
  }

  lines.push('');
  lines.push(`Summary:     ${report.summary}`);
  if (result.error) {
    lines.push(`Error:       ${result.error}`);
  }

  if (report.recommendations.length > 0) {
    lines.push('');
    lines.push('Next steps:');
    for (const rec of report.recommendations) {
      lines.push(`  - ${rec}`);
    }
  }

  return lines.join('\n');
}

export async function handleInspectCommand(
  filePath: string,
  options: InspectCommandOptions = {},
  deps: { adapter?: PdfAdapter; io?: CliIo } = {},
): Promise<number> {
  const io = deps.io ?? defaultIo;
  const report = await inspectPdf(filePath, deps.adapter);

  if (options.json) {
    io.stdout(JSON.stringify(report, null, 2));
  } else {
    const formatted = formatInspectionReport(report);
    if (!report.result.isValidPdf || report.result.encryptionStatus === 'unsupported') {
      io.stderr(formatted);
    } else {
      io.stdout(formatted);
    }
  }

  if (!report.result.isValidPdf || report.result.encryptionStatus === 'unsupported') {
    return 1;
  }
  return 0;
}
