export function formatInr(paise: number, forceDecimals = false): string {
  const rupees = (paise || 0) / 100
  const hasDecimals = forceDecimals || paise % 100 !== 0
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees)
}
