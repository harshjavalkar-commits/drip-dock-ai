import { useMemo } from "react";
import { useDeviceState, useHomeCity } from "@/hooks/useToday";
import { currencyFor, formatMoney, symbolOf } from "@/lib/currency";

/** The one picked in Profile, or else the one used in the home city. */
export function useCurrencyChoice() {
  const { data: city } = useHomeCity();
  const [picked, pick] = useDeviceState<string | null>("dripdock:currency", null);
  return { code: picked ?? currencyFor(city), pick };
}

/** Writes an amount in the person's currency. */
export function useCurrency() {
  const { code } = useCurrencyChoice();
  return useMemo(
    () =>
      Object.assign((amount: number | null | undefined) => formatMoney(amount, code), {
        symbol: symbolOf(code),
      }),
    [code],
  );
}
