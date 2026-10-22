const plurals = new Intl.PluralRules('ru');
export function noun(count: number, one: string, few: string, many: string) {
  const rule = plurals.select(count);
  return rule === 'one' ? one : rule === 'few' ? few : many;
}
