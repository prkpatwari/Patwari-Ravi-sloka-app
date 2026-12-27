import { jsPDF } from 'jspdf';
import {
  sanitizePravachanaFileName,
  type PravachanaRecord,
} from './pravachanaUtils';

const PAGE_W = 1240; // A4 @ 150 DPI
const PAGE_H = 1754;
const MARGIN_X = 76;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const MARGIN_TOP = 84;
const MARGIN_BOTTOM = 84;

const FONT_TELUGU = '"Noto Serif Telugu", "Noto Serif Devanagari", "Plus Jakarta Sans", serif';
const FONT_SANS = '"Plus Jakarta Sans", "Noto Serif Telugu", sans-serif';

const COLOR_BG = '#FFFFFF';
const COLOR_CREAM = '#FAF6EE';
const COLOR_SOFT_SAFFRON = '#FDF2E6';
const COLOR_BORDER = '#E4DDD0';
const COLOR_SAFFRON = '#B85014';
const COLOR_INK = '#1E1A16';
const COLOR_MUTED = '#665E55';

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      result.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          result.push(current);
          current = '';
        }
        // Handle extremely long unbroken tokens (such as URLs)
        if (ctx.measureText(word).width > maxWidth) {
          let slice = '';
          for (const ch of Array.from(word)) {
            if (ctx.measureText(slice + ch).width > maxWidth && slice) {
              result.push(slice);
              slice = ch;
            } else {
              slice += ch;
            }
          }
          current = slice;
        } else {
          current = word;
        }
      }
    }

    if (current) result.push(current);
  }

  return result;
}

interface PageHandle {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function createPageCanvas(): PageHandle {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas renderer for PDF export.');
  }
  ctx.fillStyle = COLOR_BG;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  // Subtle saffron accent bar along top edge
  ctx.fillStyle = COLOR_SAFFRON;
  ctx.fillRect(0, 0, PAGE_W, 12);
  ctx.textBaseline = 'top';
  return { canvas, ctx };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

export async function exportPravachanaToPdf(record: PravachanaRecord): Promise<string> {
  // Ensure loaded Telugu & Devanagari web fonts are ready before drawing to canvas
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => window.setTimeout(resolve, 2500)),
      ]);
    } catch {
      // Proceed with available system fonts
    }
  }

  const pages: PageHandle[] = [];
  let page = createPageCanvas();
  pages.push(page);
  let y = MARGIN_TOP;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > PAGE_H - MARGIN_BOTTOM) {
      page = createPageCanvas();
      pages.push(page);
      y = MARGIN_TOP;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(64);
    y += 10;
    page.ctx.font = `700 22px ${FONT_SANS}`;
    page.ctx.fillStyle = COLOR_SAFFRON;
    page.ctx.fillText(title, MARGIN_X, y);
    y += 32;
    page.ctx.strokeStyle = COLOR_BORDER;
    page.ctx.lineWidth = 1.5;
    page.ctx.beginPath();
    page.ctx.moveTo(MARGIN_X, y);
    page.ctx.lineTo(PAGE_W - MARGIN_X, y);
    page.ctx.stroke();
    y += 18;
  };

  const drawCalloutBox = (
    heading: string,
    body: string,
    options: { bg: string; border: string; font: string; fontSize: number; lineHeight: number }
  ) => {
    const padX = 28;
    const padY = 24;
    const innerW = CONTENT_W - padX * 2;
    page.ctx.font = `400 ${options.fontSize}px ${options.font}`;
    const lines = wrapTextLines(page.ctx, body, innerW);

    // Split across pages gracefully if a box is very tall
    let idx = 0;
    let firstChunk = true;
    while (idx < lines.length) {
      const availH = PAGE_H - MARGIN_BOTTOM - y;
      const headingH = firstChunk && heading ? 36 : 0;
      const minBoxH = padY * 2 + headingH + options.lineHeight;
      if (availH < minBoxH) {
        page = createPageCanvas();
        pages.push(page);
        y = MARGIN_TOP;
      }

      const maxLines = Math.max(
        1,
        Math.floor((PAGE_H - MARGIN_BOTTOM - y - padY * 2 - headingH) / options.lineHeight)
      );
      const chunk = lines.slice(idx, idx + maxLines);
      const boxH = padY * 2 + headingH + chunk.length * options.lineHeight;

      drawRoundedRect(page.ctx, MARGIN_X, y, CONTENT_W, boxH, 16, options.bg, options.border);

      let cursorY = y + padY;
      if (firstChunk && heading) {
        page.ctx.font = `700 18px ${FONT_SANS}`;
        page.ctx.fillStyle = COLOR_SAFFRON;
        page.ctx.fillText(heading, MARGIN_X + padX, cursorY);
        cursorY += headingH;
      }

      page.ctx.font = `400 ${options.fontSize}px ${options.font}`;
      page.ctx.fillStyle = COLOR_INK;
      for (const line of chunk) {
        if (line) {
          page.ctx.fillText(line, MARGIN_X + padX, cursorY);
        }
        cursorY += options.lineHeight;
      }

      y += boxH + 22;
      idx += chunk.length;
      firstChunk = false;
    }
  };

  // Document Header Banner
  const titleFont = `700 36px ${FONT_TELUGU}`;
  page.ctx.font = titleFont;
  const titleLines = wrapTextLines(page.ctx, record.title, CONTENT_W - 56);
  const metaParts: string[] = [
    `Skill: @${record.skill || 'vedic-guru'}`,
    record.sourceLabel,
    new Date(record.createdAt).toLocaleString(),
  ];
  if (record.provider === 'google-search-fallback') {
    metaParts.push('Google Online Search');
  }
  const metaText = metaParts.join('  ·  ');
  page.ctx.font = `500 17px ${FONT_SANS}`;
  const metaLines = wrapTextLines(page.ctx, metaText, CONTENT_W - 56);

  const headerH = 28 + 26 + titleLines.length * 52 + 12 + metaLines.length * 26 + 24;
  drawRoundedRect(page.ctx, MARGIN_X, y, CONTENT_W, headerH, 18, COLOR_CREAM, COLOR_BORDER);

  let hy = y + 24;
  page.ctx.font = `700 16px ${FONT_SANS}`;
  page.ctx.fillStyle = COLOR_SAFFRON;
  page.ctx.fillText('PATWARI RAVI SLOKA PLAYER  ·  @VEDIC-GURU PRAVACHANA', MARGIN_X + 28, hy);
  hy += 30;

  page.ctx.font = titleFont;
  page.ctx.fillStyle = COLOR_INK;
  for (const line of titleLines) {
    page.ctx.fillText(line, MARGIN_X + 28, hy);
    hy += 52;
  }
  hy += 8;

  page.ctx.font = `500 17px ${FONT_SANS}`;
  page.ctx.fillStyle = COLOR_MUTED;
  for (const line of metaLines) {
    page.ctx.fillText(line, MARGIN_X + 28, hy);
    hy += 26;
  }

  y += headerH + 26;

  // Vedic Metadata block
  if (record.vedicMeta) {
    const entries: string[] = [];
    if (record.vedicMeta.source) entries.push(`Source (మూలం): ${record.vedicMeta.source}`);
    if (record.vedicMeta.deity) entries.push(`Deity (దేవత): ${record.vedicMeta.deity}`);
    if (record.vedicMeta.meter) entries.push(`Meter (ఛందస్సు): ${record.vedicMeta.meter}`);
    if (record.vedicMeta.script) entries.push(`Script (లిపి): ${record.vedicMeta.script}`);
    if (record.vedicMeta.svaraNote) entries.push(`Svara: ${record.vedicMeta.svaraNote}`);
    if (entries.length > 0) {
      drawCalloutBox('వేద వివరాలు (@vedic-guru Context)', entries.join('\n'), {
        bg: COLOR_CREAM,
        border: COLOR_BORDER,
        font: FONT_TELUGU,
        fontSize: 20,
        lineHeight: 34,
      });
    }
  }

  if (record.summary) {
    drawCalloutBox('పరిచయం (INTRODUCTION)', record.summary, {
      bg: COLOR_CREAM,
      border: COLOR_BORDER,
      font: FONT_TELUGU,
      fontSize: 22,
      lineHeight: 38,
    });
  }

  if (record.originalText) {
    drawCalloutBox('మూల పాఠ్యం (ORIGINAL TEXT)', record.originalText, {
      bg: '#FFFFFF',
      border: COLOR_BORDER,
      font: FONT_TELUGU,
      fontSize: 25,
      lineHeight: 46,
    });
  }

  if (record.pronunciationGuide) {
    drawCalloutBox('స్వర & ఉచ్చారణ మార్గదర్శకం (@VEDIC-GURU CHANTING GUIDE)', record.pronunciationGuide, {
      bg: COLOR_SOFT_SAFFRON,
      border: '#E9C5A8',
      font: FONT_TELUGU,
      fontSize: 21,
      lineHeight: 38,
    });
  }

  // Word-by-word meanings
  if (record.wordMeanings.length > 0) {
    drawSectionHeading('పదార్థం — Word-by-Word Meaning');

    for (let i = 0; i < record.wordMeanings.length; i++) {
      const item = record.wordMeanings[i];
      const wordTitle = item.transliteration
        ? `${i + 1}. ${item.word}  (${item.transliteration})`
        : `${i + 1}. ${item.word}`;
      const details: string[] = [];
      if (item.teluguMeaning) details.push(`తెలుగు: ${item.teluguMeaning}`);
      if (item.meaning) details.push(`English: ${item.meaning}`);
      if (item.nuance) details.push(`విశేషం: ${item.nuance}`);

      page.ctx.font = `700 22px ${FONT_TELUGU}`;
      const wordLines = wrapTextLines(page.ctx, wordTitle, CONTENT_W - 44);
      page.ctx.font = `400 20px ${FONT_TELUGU}`;
      const detailLines = wrapTextLines(page.ctx, details.join('\n'), CONTENT_W - 44);
      const cardH = 18 + wordLines.length * 36 + 6 + detailLines.length * 34 + 16;

      ensureSpace(cardH + 12);
      drawRoundedRect(
        page.ctx,
        MARGIN_X,
        y,
        CONTENT_W,
        cardH,
        12,
        i % 2 === 0 ? COLOR_CREAM : '#FFFFFF',
        COLOR_BORDER
      );

      let cy = y + 16;
      page.ctx.font = `700 22px ${FONT_TELUGU}`;
      page.ctx.fillStyle = COLOR_SAFFRON;
      for (const line of wordLines) {
        page.ctx.fillText(line, MARGIN_X + 22, cy);
        cy += 36;
      }
      cy += 4;
      page.ctx.font = `400 20px ${FONT_TELUGU}`;
      page.ctx.fillStyle = COLOR_INK;
      for (const line of detailLines) {
        if (line) page.ctx.fillText(line, MARGIN_X + 22, cy);
        cy += 34;
      }

      y += cardH + 12;
    }
    y += 14;
  }

  if (record.teluguTranslation) {
    drawCalloutBox('తెలుగు భావం (TELUGU TRANSLATION)', record.teluguTranslation, {
      bg: COLOR_SOFT_SAFFRON,
      border: '#E9C5A8',
      font: FONT_TELUGU,
      fontSize: 23,
      lineHeight: 42,
    });
  }

  if (record.pravachanaDiscourse) {
    drawSectionHeading('ప్రవచన కర్త వివరణ — Pravachana Discourse');
    const paras = record.pravachanaDiscourse
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    page.ctx.font = `400 23px ${FONT_TELUGU}`;
    for (const para of paras) {
      const lines = wrapTextLines(page.ctx, para, CONTENT_W);
      for (const line of lines) {
        ensureSpace(44);
        if (line) {
          page.ctx.font = `400 23px ${FONT_TELUGU}`;
          page.ctx.fillStyle = COLOR_INK;
          page.ctx.fillText(line, MARGIN_X, y);
        }
        y += 42;
      }
      y += 18;
    }
  }

  if (record.keyTakeaways.length > 0) {
    drawSectionHeading('ముఖ్య సందేశం — Key Takeaways');
    page.ctx.font = `400 22px ${FONT_TELUGU}`;
    record.keyTakeaways.forEach((point, idx) => {
      const lines = wrapTextLines(page.ctx, `${idx + 1}. ${point}`, CONTENT_W - 12);
      for (const line of lines) {
        ensureSpace(40);
        page.ctx.font = `400 22px ${FONT_TELUGU}`;
        page.ctx.fillStyle = COLOR_INK;
        page.ctx.fillText(line, MARGIN_X + 6, y);
        y += 38;
      }
      y += 8;
    });
    y += 12;
  }

  if (record.sources.length > 0) {
    drawSectionHeading('References (Google Search)');
    record.sources.forEach((src, idx) => {
      const title = `${idx + 1}. ${src.title || src.url}`;
      const titleLines = wrapTextLines(page.ctx, title, CONTENT_W);
      const urlLines = wrapTextLines(page.ctx, src.url, CONTENT_W - 24);
      ensureSpace(titleLines.length * 30 + urlLines.length * 24 + 16);

      page.ctx.font = `600 18px ${FONT_SANS}`;
      page.ctx.fillStyle = COLOR_SAFFRON;
      for (const line of titleLines) {
        page.ctx.fillText(line, MARGIN_X, y);
        y += 28;
      }
      page.ctx.font = `400 15px ${FONT_SANS}`;
      page.ctx.fillStyle = COLOR_MUTED;
      for (const line of urlLines) {
        page.ctx.fillText(line, MARGIN_X + 20, y);
        y += 22;
      }
      y += 10;
    });
  }

  // Stamp footers on all pages
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    const fy = PAGE_H - 52;
    p.ctx.strokeStyle = COLOR_BORDER;
    p.ctx.lineWidth = 1;
    p.ctx.beginPath();
    p.ctx.moveTo(MARGIN_X, fy - 12);
    p.ctx.lineTo(PAGE_W - MARGIN_X, fy - 12);
    p.ctx.stroke();

    p.ctx.font = `500 16px ${FONT_SANS}`;
    p.ctx.fillStyle = COLOR_MUTED;
    p.ctx.fillText('Patwari Ravi Sloka Player  ·  @vedic-guru', MARGIN_X, fy);
    const rightLabel = `Page ${idx + 1} of ${totalPages}`;
    const rw = p.ctx.measureText(rightLabel).width;
    p.ctx.fillText(rightLabel, PAGE_W - MARGIN_X - rw, fy);
  });

  // Assemble A4 PDF
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();
  pages.forEach((p, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = p.canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
  });

  const fileName = sanitizePravachanaFileName(record.title, 'pdf');
  pdf.save(fileName);
  return fileName;
}
