import type { Numbers } from "../format.js";
import type { NumberFormatter } from "./host.js";

/**
 * The app's separators, applied by hand: some languages leave a 4-digit number ungrouped,
 * and the cards always group, as the terminal does.
 */
export function localeNumbers(i18n: NumberFormatter): Numbers {
  const separators = () => {
    const found = /^11(\D?)111(\D)5$/.exec(i18n.Number(11111.5, { maxFraction: 1 }));
    return { group: found?.[1] || ",", decimal: found?.[2] ?? "." };
  };
  const grouped = (digits: string, group: string) => {
    let result = digits.slice(-3);
    for (let end = digits.length - 3; end > 0; end -= 3)
      result = digits.slice(Math.max(0, end - 3), end) + group + result;
    return result;
  };
  const write = (value: number, decimals: number) => {
    const [whole, fraction] = Math.abs(value).toFixed(decimals).split(".") as [string, string?];
    const { group, decimal } = separators();
    const sign = value < 0 && /[1-9]/.test(`${whole}${fraction ?? ""}`) ? "-" : "";
    return sign + grouped(whole, group) + (fraction ? decimal + fraction : "");
  };
  return { integer: (value) => write(value, 0), cents: (value) => write(value, 2) };
}
