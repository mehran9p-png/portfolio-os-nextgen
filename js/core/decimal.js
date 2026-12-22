const SCALE = 10n ** 18n

export function digits(value) {
  return String(value).trim().replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) & 15))
    .replace(/[٬,]/g, '').replace(/٫/g, '.').replace(/−/g, '-')
}

export function dec(value) {
  if (typeof value === 'bigint') return value
  const raw = digits(value)
  if (typeof value !== 'string' || !/^[+-]?(?:\d+|\d*\.\d{1,18})$/.test(raw))
    throw new TypeError('decimal')
  const [whole, fraction=''] = raw.replace(/^[+-]/,'').split('.')
  return (raw.startsWith('-') ? -1n : 1n) *
    (BigInt(whole || '0') * SCALE + BigInt(fraction.padEnd(18,'0')))
}

export function fmt(value) {
  const x = dec(value), a = x < 0n ? -x : x
  const tail = String(a % SCALE).padStart(18,'0').replace(/0+$/,'')
  return (x < 0n ? '-' : '') + String(a / SCALE) + (tail ? '.' + tail : '')
}

// Round ties away from zero, including negative fees and returns.
export function rounded(a,b){
 if(!b)throw RangeError('division')
 const abs=x=>x<0n?-x:x
 return ((a<0n)!==(b<0n)?-1n:1n)*((abs(a)+abs(b)/2n)/abs(b))
}
export const mul = (a,b) => rounded(dec(a)*dec(b),SCALE)
export const div = (a,b) => rounded(dec(a)*SCALE,dec(b))
// Convert dimensionless ratios only, never raw balances.
export const ratio = (a,b) => Number(fmt(div(a,b)))
export const sum = values => values.reduce((n,x) => n + dec(x),0n)
