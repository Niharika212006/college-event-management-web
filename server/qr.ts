import crypto from 'node:crypto'
import QRCode from 'qrcode'

const TICKET_SECRET = process.env.JWT_SECRET || 'campuspulse-ticket-signing-secret'

export function generateTicketCode(): string {
  const partA = crypto.randomBytes(2).toString('hex').toUpperCase()
  const partB = crypto.randomBytes(2).toString('hex').toUpperCase()
  return `CP-${partA}-${partB}`
}

export function signTicket(ticketCode: string, eventId: number, userId: number): string {
  return crypto
    .createHmac('sha256', TICKET_SECRET)
    .update(`${ticketCode}:${eventId}:${userId}`)
    .digest('hex')
    .slice(0, 16)
}

export function verifyTicketSignature(
  ticketCode: string,
  eventId: number,
  userId: number,
  signature: string
): boolean {
  const expected = signTicket(ticketCode, eventId, userId)
  const a = Buffer.from(expected)
  const b = Buffer.from(signature)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export function buildQrPayload(ticketCode: string, eventId: number, signature: string): string {
  return JSON.stringify({
    v: 1,
    code: ticketCode,
    eventId,
    sig: signature,
  })
}

export async function renderQrSvg(payload: string): Promise<string> {
  return QRCode.toString(payload, {
    type: 'svg',
    margin: 2,
    width: 220,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  })
}
