// Words that prove which way a text speaks to the reader. Only words that cannot mean anything else are here:
// a short honest list beats a long one that cries wolf. Add your own in the passport, see `breach`.
//
// "Sie" with a capital in the middle of a sentence is the polite you. At the start it can be "they" or "it", so
// it is counted there only when the English source says "you" and a fitting verb follows: "Sie können" yes,
// "Sie kostet" no. That is what `opening` is for. See `find` in text.mjs for the marker syntax.

const RU_YOU = 'вы вас вам вами ваш ваша ваше ваши вашего вашей вашему вашим вашими ваших вашем вашу'.split(' ');
const RU_THOU = 'ты тебя тебе тобой твой твоя твоё твое твои твоего твоей твоему твоим твоими твоих твоём твоем твою'.split(' ');

export const ADDRESS = {
  de: {
    formal: ['Sie', 'Ihnen', 'Ihr', 'Ihre', 'Ihrem', 'Ihren', 'Ihrer', 'Ihres'],
    opening: { formal: ['^Sie *en', '^Sie *rn', '^Sie *ln', '^Sie sind', '^Ihr', '^Ihre', '^Ihrem', '^Ihren', '^Ihrer', '^Ihres'] },
    informal: ['du', 'dich', 'dir', 'dein', 'deine', 'deinem', 'deinen', 'deiner', 'deines', '^klicke', '^tippe', '^wähle', '^gib', '^drücke'],
  },
  fr: {
    formal: ['vous', '*-vous', 'votre', 'vos', 'veuillez', '!rendez-vous', '^*ez', '!chez', '!assez', '!nez'],
    informal: ['tu', '*-tu', 'toi', '*-toi', 'tes', 'ta', "t'*", 't’*'],
  },
  es: { formal: ['usted'], informal: ['tú', 'tu', 'tus', 'te', 'ti', 'contigo', 'tuyo', 'tuya', 'tuyos', 'tuyas'] },
  it: { formal: ['Lei', 'Suo', 'Sua', 'Suoi', 'Sue'], informal: ['tu', 'tuo', 'tua', 'tuoi', 'tue', 'ti', 'te'] },
  nl: { formal: ['u', 'uw', 'uzelf'], informal: ['je', 'jij', 'jou', 'jouw', 'jezelf', 'jullie'] },
  pl: {
    formal: ['Pan', 'Pani', 'Pana', 'Panu', 'Panią', 'Państwo', 'Państwa', 'Państwu'],
    informal: ['ty', 'ciebie', 'cię', 'tobie', 'tobą', 'twój', 'twoja', 'twoje', 'twoi', 'twojego', 'twojej', 'twojemu', 'twoim', 'twoimi', 'twoich', 'twoją', 'możesz', 'chcesz', 'masz', 'musisz', 'jesteś'],
  },
  ru: {
    formal: [...RU_YOU, '^*йте', '^*ьте', '^*ите', '^*тесь', 'можете', 'хотите', 'сможете', 'увидите', 'получите', '!сайте', '!байте'],
    informal: [...RU_THOU, 'можешь', 'хочешь', 'сможешь', 'увидишь', 'получишь', '^нажми', '^выбери', '^введи', '^попробуй', '^проверь', '^открой', '^добавь', '^создай', '^сохрани', '^удали', '^подожди', '^войди', '^зайди', '^перейди', '^укажи', '^включи', '^выключи', '^отключи', '^загрузи', '^скачай', '^найди', '^обнови', '^отправь', '^повтори', '^послушай', '^подпишись', '^поделись'],
  },
  uk: {
    formal: ['ви', 'вас', 'вам', 'вами', 'ваш', 'ваша', 'ваше', 'ваші', 'вашого', 'вашої', 'вашій', 'вашому', 'вашим', 'вашими', 'ваших', 'вашу', '^*іть', '^*йте', '^*іться', '^*йтеся', '^перевірте', '^залиште', '^дозвольте', 'можете', 'хочете'],
    informal: ['ти', 'тебе', 'тобі', 'тобою', 'твій', 'твоя', 'твоє', 'твої', 'твого', 'твоєї', 'твоєму', 'твоїм', 'твоїми', 'твоїх', 'твою', 'можеш', 'хочеш', '^натисни', '^вибери', '^введи', '^спробуй', '^перевір', '^відкрий', '^додай', '^створи', '^збережи', '^видали'],
  },
  cs: {
    formal: ['vy', 'vás', 'vám', 'vámi', 'váš', 'vaše', 'vaši', 'vašeho', 'vaší', 'vašemu', 'vašich', 'vašim', 'vašimi', 'můžete', 'chcete', 'máte'],
    informal: ['tebe', 'tobě', 'tvůj', 'tvoje', 'tvého', 'tvému', 'tvých', 'můžeš', 'chceš', 'máš'],
  },
  tr: { formal: ['siz', 'sizi', 'size', 'sizin', 'sizinle', 'sizden'], informal: ['sen', 'seni', 'sana', 'senin', 'seninle', 'senden'] },
  hu: { formal: ['Ön', 'Önt', 'Önnek', 'Önnel', 'Önök'], informal: ['téged', 'neked', 'veled', 'tőled', 'rólad'] },
};

export const base = (locale) => locale.split(/[-_]/)[0].toLowerCase();

// Words that must not appear when the passport says `address` for this language.
// `you`: the source text speaks to the reader, so a capital at the start of a sentence can be trusted more.
export function breachWords(locale, { address, breach = [] } = {}, you = false) {
  if (address !== 'formal' && address !== 'informal') return breach;
  const own = ADDRESS[base(locale)] ?? {}, wrong = address === 'formal' ? 'informal' : 'formal';
  return [...(own[wrong] ?? []), ...((you && own.opening?.[wrong]) || []), ...breach];
}
