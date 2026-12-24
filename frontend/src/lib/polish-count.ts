const rules = new Intl.PluralRules("pl-PL");
const numbers = new Intl.NumberFormat("pl-PL");

export function polishCount(count: number, one: string, few: string, many: string) {
  const form = rules.select(count);
  return `${numbers.format(count)} ${form === "one" ? one : form === "few" ? few : many}`;
}

export function predictionCount(count: number) {
  return polishCount(count, "typ", "typy", "typów");
}
