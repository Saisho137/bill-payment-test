const formatters = new Map<string, Intl.NumberFormat>();

function formatterFor(currency: string, locale: string): Intl.NumberFormat {
  const key = `${locale}|${currency}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      // Colombian pesos are shown without decimals
      maximumFractionDigits: currency === 'COP' ? 0 : 2,
      minimumFractionDigits: currency === 'COP' ? 0 : 2
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

/** 34_990_000 cents → "$ 349.900" (es-CO) */
export function formatMoney(amountInCents: number, currency: string, locale = 'es-CO'): string {
  return formatterFor(currency, locale).format(amountInCents / 100);
}
