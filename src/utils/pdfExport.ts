import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

export type PdfOrientation = 'portrait' | 'landscape';

export interface PdfSectionCapture {
  element: HTMLElement;
  orientation: PdfOrientation;
  footerLabel: string;
}

const MM_TO_PT = 1; // jsPDF uses mm when unit: 'mm'
const PAGE_SIZES_MM: Record<PdfOrientation, { w: number; h: number }> = {
  portrait: { w: 210, h: 297 },
  landscape: { w: 297, h: 210 },
};

const MARGIN_X_MM = 10;
const MARGIN_TOP_MM = 10;
const MARGIN_BOTTOM_MM = 14; // leaves clean room for Thai footer strip

function renderThaiFooterDataUrl(
  leftText: string,
  rightText: string,
  widthMm: number
): string {
  const pxPerMm = 6;
  const heightMm = 7;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthMm * pxPerMm);
  canvas.height = Math.round(heightMm * pxPerMm);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(canvas.width, 2);
  ctx.stroke();

  const fontSize = Math.round(2.7 * pxPerMm);
  ctx.font = `500 ${fontSize}px "Noto Sans Thai", "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#475569';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillText(leftText, 0, canvas.height * 0.58);

  ctx.textAlign = 'right';
  ctx.fillText(rightText, canvas.width, canvas.height * 0.58);

  return canvas.toDataURL('image/png');
}

function collectSafeBreakOffsetsPx(root: HTMLElement, scale: number): number[] {
  const rootRect = root.getBoundingClientRect();
  const candidates = new Set<number>([0]);

  const nodes = root.querySelectorAll('tr, [data-pdf-keep]');
  nodes.forEach((node) => {
    const rect = node.getBoundingClientRect();
    const bottom = Math.round((rect.bottom - rootRect.top) * scale);
    if (bottom > 0) {
      candidates.add(bottom);
    }
  });

  candidates.add(Math.round(rootRect.height * scale));
  return Array.from(candidates).sort((a, b) => a - b);
}

interface SlicedPageInfo {
  orientation: PdfOrientation;
  footerLabel: string;
  imageDataUrl: string;
  drawWidthMm: number;
  drawHeightMm: number;
}

async function captureAndSliceSection(
  section: PdfSectionCapture
): Promise<SlicedPageInfo[]> {
  const { element, orientation, footerLabel } = section;
  const pageSize = PAGE_SIZES_MM[orientation];
  const contentWidthMm = pageSize.w - MARGIN_X_MM * 2;
  const contentHeightMm = pageSize.h - MARGIN_TOP_MM - MARGIN_BOTTOM_MM;

  const scale = 2;
  const safeBreaks = collectSafeBreakOffsetsPx(element, scale);

  const canvas = await html2canvas(element, {
    scale,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#ffffff',
    logging: false,
    windowWidth: element.scrollWidth,
    windowHeight: element.scrollHeight,
  });

  const canvasWidth = canvas.width;
  const canvasHeight = canvas.height;
  if (canvasWidth === 0 || canvasHeight === 0) {
    throw new Error('ไม่สามารถเรนเดอร์เนื้อหารายงานสำหรับสร้าง PDF ได้');
  }

  const pxPerMm = canvasWidth / contentWidthMm;
  const maxSliceHeightPx = Math.floor(contentHeightMm * pxPerMm);

  const slices: SlicedPageInfo[] = [];
  let cursorY = 0;

  while (cursorY < canvasHeight - 2) {
    const targetEndY = cursorY + maxSliceHeightPx;

    let endY: number;
    if (targetEndY >= canvasHeight) {
      endY = canvasHeight;
    } else {
      // Snap back to the last safe row/block boundary that keeps progress meaningful
      const minAcceptableY = cursorY + Math.floor(maxSliceHeightPx * 0.25);
      let snapped = -1;
      for (let i = safeBreaks.length - 1; i >= 0; i--) {
        const b = safeBreaks[i];
        if (b <= targetEndY && b >= minAcceptableY) {
          snapped = b;
          break;
        }
      }
      endY = snapped > cursorY ? snapped : targetEndY;
    }

    const sliceHeightPx = Math.max(1, endY - cursorY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvasWidth;
    sliceCanvas.height = sliceHeightPx;
    const sCtx = sliceCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, canvasWidth, sliceHeightPx);
      sCtx.drawImage(
        canvas,
        0,
        cursorY,
        canvasWidth,
        sliceHeightPx,
        0,
        0,
        canvasWidth,
        sliceHeightPx
      );
    }

    slices.push({
      orientation,
      footerLabel,
      imageDataUrl: sliceCanvas.toDataURL('image/png', 0.98),
      drawWidthMm: contentWidthMm * MM_TO_PT,
      drawHeightMm: sliceHeightPx / pxPerMm,
    });

    cursorY = endY;
  }

  return slices;
}

export function sanitizePdfFilename(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export async function exportSectionsToPdf(
  sections: PdfSectionCapture[],
  filename: string
): Promise<{ pageCount: number }> {
  if (sections.length === 0) {
    throw new Error('ไม่มีหน้าเอกสารที่ต้องการส่งออก');
  }

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // proceed even if a font fails to report ready
    }
  }

  // Give browser one paint frame so fonts & tables settle cleanly
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );

  const allPages: SlicedPageInfo[] = [];
  for (const section of sections) {
    const pages = await captureAndSliceSection(section);
    allPages.push(...pages);
  }

  const first = allPages[0];
  const doc = new jsPDF({
    orientation: first.orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const totalPages = allPages.length;

  allPages.forEach((page, index) => {
    const pageSize = PAGE_SIZES_MM[page.orientation];
    if (index > 0) {
      doc.addPage('a4', page.orientation);
    }

    doc.addImage(
      page.imageDataUrl,
      'PNG',
      MARGIN_X_MM,
      MARGIN_TOP_MM,
      page.drawWidthMm,
      page.drawHeightMm,
      undefined,
      'FAST'
    );

    const footerWidthMm = pageSize.w - MARGIN_X_MM * 2;
    const footerDataUrl = renderThaiFooterDataUrl(
      page.footerLabel,
      `หน้า ${index + 1} / ${totalPages}`,
      footerWidthMm
    );
    if (footerDataUrl) {
      doc.addImage(
        footerDataUrl,
        'PNG',
        MARGIN_X_MM,
        pageSize.h - 11,
        footerWidthMm,
        7,
        undefined,
        'FAST'
      );
    }
  });

  const finalName = sanitizePdfFilename(filename).endsWith('.pdf')
    ? sanitizePdfFilename(filename)
    : `${sanitizePdfFilename(filename)}.pdf`;

  doc.save(finalName);
  return { pageCount: totalPages };
}
