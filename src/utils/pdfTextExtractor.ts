import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  hasEOL?: boolean;
}

/**
 * Extracts text from a PDF entirely offline in the browser / Android WebView,
 * reconstructing visual lines by baseline Y-coordinate so Vedic chants and
 * Unicode svara marks stay lined up cleanly.
 */
export async function extractTextFromPdfFile(file: File): Promise<{
  text: string;
  pageCount: number;
}> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const pageBlocks: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const rawItem of content.items as PdfTextItemLike[]) {
      const str = typeof rawItem.str === 'string' ? rawItem.str : '';
      const y = Array.isArray(rawItem.transform) ? rawItem.transform[5] : null;

      if (lastY !== null && y !== null && Math.abs(y - lastY) > 5) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
      }

      if (str) {
        if (currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ')) {
          currentLine += ' ';
        }
        currentLine += str;
      }

      if (rawItem.hasEOL && currentLine.trim()) {
        lines.push(currentLine.trim());
        currentLine = '';
        lastY = null;
        continue;
      }

      if (y !== null) lastY = y;
    }

    if (currentLine.trim()) lines.push(currentLine.trim());
    if (lines.length > 0) pageBlocks.push(lines.join('\n'));
  }

  const combined = pageBlocks.join('\n\n').trim();
  if (!combined) {
    throw new Error(
      'No selectable text was found in this PDF (it may be scanned images). Upload a text-based PDF, a .txt file, or paste the chant text directly.'
    );
  }

  return { text: combined, pageCount: pdf.numPages };
}
