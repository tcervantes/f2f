import qrcode from '../vendor/qrcode.cjs';

// Invite URLs are ASCII (location.href percent-encodes non-ASCII components).
export async function drawQR(canvas, text) {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const cells = qr.getModuleCount();
  const margin = 4;
  const scale = 8;
  canvas.width = canvas.height = (cells + 2 * margin) * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw a QR code. Use the pairing code.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      if (qr.isDark(row, column)) ctx.fillRect((column + margin) * scale, (row + margin) * scale, scale, scale);
    }
  }
}
