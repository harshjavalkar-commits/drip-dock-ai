/** Currency by country, for the currencies someone can pick. Everyone else can pick one too. */
const COUNTRIES: Record<string, string> = {
  India: "INR",
  "United States": "USD",
  "United Kingdom": "GBP",
  Canada: "CAD",
  Australia: "AUD",
  "New Zealand": "NZD",
  Japan: "JPY",
  Singapore: "SGD",
  "United Arab Emirates": "AED",
  Switzerland: "CHF",
  Brazil: "BRL",
  "South Africa": "ZAR",
};
const EURO =
  "Austria Belgium Croatia Cyprus Estonia Finland France Germany Greece Ireland Italy Latvia Lithuania Luxembourg Malta Netherlands Portugal Slovakia Slovenia Spain";
for (const country of EURO.split(" ")) COUNTRIES[country] = "EUR";
export const CURRENCIES = [...new Set(Object.values(COUNTRIES))].sort();

/** "Pune, Maharashtra, India" ends in the country. Without a city, the usual dollars. */
export function currencyFor(city: string | null | undefined): string {
  return COUNTRIES[city?.split(",").at(-1)?.trim() ?? ""] ?? "USD";
}

/** Only how an amount is shown. Nothing is converted. */
export function formatMoney(amount: number | null | undefined, code: string): string {
  if (amount == null) return "—";
  const whole = Number(amount) % 1 === 0 || code === "JPY";
  return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(Number(amount));
}
export const symbolOf = (code: string) =>
  formatMoney(0, code).replace(/[\d.,\s\u00a0]/g, "") || code;
