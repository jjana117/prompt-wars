import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

export function QrCode({ value, size = 200 }: { value: string; size?: number }) {
  const [qr, setQr] = useState<{ value: string; src: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(value, { width: size * 2, margin: 1, color: { dark: '#0E0F1A', light: '#FFFFFF' } })
      .then((src) => {
        if (!cancelled) setQr({ value, src })
      })
      .catch((err) => console.error('QR code generation failed', err))
    return () => {
      cancelled = true
    }
  }, [value, size])

  if (qr?.value !== value) return <div className="qr qr-placeholder" style={{ width: size, height: size }} />
  return <img className="qr" src={qr.src} width={size} height={size} alt={`QR code linking to ${value}`} />
}
