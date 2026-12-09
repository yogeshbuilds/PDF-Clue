import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';

export interface PdfFixtureOptions {
  userPassword?: string;
  ownerPassword?: string;
  pages?: number;
  title?: string;
  author?: string;
}

export async function generatePdfBuffer(options: PdfFixtureOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const docOptions: PDFKit.PDFDocumentOptions = {};
    if (options.userPassword !== undefined) {
      docOptions.userPassword = options.userPassword;
    }
    if (options.ownerPassword !== undefined) {
      docOptions.ownerPassword = options.ownerPassword;
    }
    const info: PDFKit.DocumentInfo = {};
    if (options.title !== undefined) {
      info.Title = options.title;
    }
    if (options.author !== undefined) {
      info.Author = options.author;
    }
    if (Object.keys(info).length > 0) {
      docOptions.info = info;
    }

    const doc = new PDFDocument(docOptions);
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageCount = options.pages ?? 1;
    for (let i = 0; i < pageCount; i += 1) {
      if (i > 0) {
        doc.addPage();
      }
      doc.fontSize(12).text(`PDF Clue test fixture page ${i + 1}`);
    }

    doc.end();
  });
}

export async function createFixtureDir(): Promise<{
  dir: string;
  cleanup: () => Promise<void>;
}> {
  const dir = await mkdtemp(join(tmpdir(), 'pdf-clue-test-'));
  return {
    dir,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function writePdfFixture(
  dir: string,
  fileName: string,
  options: PdfFixtureOptions = {},
): Promise<string> {
  const filePath = join(dir, fileName);
  const buffer = await generatePdfBuffer(options);
  await writeFile(filePath, buffer);
  return filePath;
}

export async function writeRawFixture(
  dir: string,
  fileName: string,
  content: string | Buffer,
): Promise<string> {
  const filePath = join(dir, fileName);
  await writeFile(filePath, content);
  return filePath;
}

export function buildUnsupportedEncryptionPdf(): Buffer {
  return Buffer.from(
    [
      '%PDF-1.7',
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj',
      '3 0 obj << /Filter /Adobe.PubSec /V 4 /R 4 /Length 128 >> endobj',
      'trailer << /Size 4 /Root 1 0 R /Encrypt 3 0 R >>',
      'startxref',
      '0',
      '%%EOF',
      '',
    ].join('\n'),
    'latin1',
  );
}
