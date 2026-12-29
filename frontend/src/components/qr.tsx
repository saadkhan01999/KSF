/* A QR code for a partner's referral link (2.12.0), drawn as SVG on screen
   and saved as a PNG. Encoded in the browser by ZXing, which KSF already
   ships for the barcode scanner, so no link ever leaves for a QR service. */

import { useMemo } from 'react';
import { QRCodeDecoderErrorCorrectionLevel, QRCodeEncoder } from '@zxing/library';

const QUIET = 4;

/** The dark modules, row by row. Medium error correction survives a crease on a printed poster. */
export function qrModules(text: string): boolean[][] {
  const matrix = QRCodeEncoder.encode(text, QRCodeDecoderErrorCorrectionLevel.M).getMatrix();
  const size = matrix.getWidth();
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (__, x) => matrix.get(x, y) === 1));
}

export function QrCode({ text, size = 220, label }: { text: string; size?: number; label: string }) {
  const modules = useMemo(() => qrModules(text), [text]);
  const count = modules.length + QUIET * 2;
  const path = useMemo(() => modules.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ''))).join(''), [modules]);
  return (
    <svg className="qr" role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${count} ${count}`} shapeRendering="crispEdges">
      <rect width={count} height={count} fill="#fff" />
      <path d={path} fill="#0b1a13" />
    </svg>
  );
}

/** A PNG of the code, `scale` pixels a module, with a caption underneath. */
export function qrPng(text: string, caption: string, scale = 12): string {
  const modules = qrModules(text);
  const count = modules.length + QUIET * 2;
  const side = count * scale;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side + 56;
  const pen = canvas.getContext('2d');
  if (!pen) return '';
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#0b1a13';
  modules.forEach((row, y) => row.forEach((dark, x) => { if (dark) pen.fillRect((x + QUIET) * scale, (y + QUIET) * scale, scale, scale); }));
  pen.font = '600 26px system-ui, sans-serif';
  pen.textAlign = 'center';
  pen.fillText(caption, side / 2, side + 30);
  return canvas.toDataURL('image/png');
}

export function downloadDataUrl(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
