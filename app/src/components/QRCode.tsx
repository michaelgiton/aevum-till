import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

export function QRCodeCanvas({ value, size = 168 }: { value: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && value) {
      QRCode.toCanvas(ref.current, value, {
        width: size,
        margin: 1,
        color: { dark: '#12211c', light: '#ffffff' },
      }).catch(() => undefined);
    }
  }, [value, size]);
  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="qr-canvas"
      aria-label="QR code for this payment link"
    />
  );
}
