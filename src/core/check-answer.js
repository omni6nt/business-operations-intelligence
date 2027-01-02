// Checks what an AI model wrote against the records, sentence by sentence, before anyone reads
// it. A model can misread a true record: "lasts 3.5 days" can come back as "about a month".
// A sentence with a figure, a date or a code that the records do not hold is left out, and so
// is one that claims the model did something only a person can do.
//
// It checks figures and claims of action. It cannot judge wording, so it never says "true".

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const WORD = Object.keys(WORDS).join("|");
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = `(${MONTHS.join("|")})[a-z]*`;
const TIME = "minute|min|hour|hr|day|week|month|year";
const number = String.raw`\d[\d,]*(?:\.\d+)?`;
const toNumber = (text) => WORDS[text.toLowerCase()] ?? Number(text.replaceAll(",", ""));
const unitOf = (text) => ({ min: "minute", hr: "hour" })[text.toLowerCase()] ?? text.toLowerCase();

const SPAN = new RegExp(String.raw`(?<![\w.])(${number}|${WORD})(?:\s*(?:–|—|-|to|or)\s*(${number}|${WORD}))?[\s-]*(${TIME})s?\b`, "gi");
const DATE = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}\b(?:,?\s+\d{4})?|\b${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+\d{4})?`, "gi");
const ISO = /\b\d{4}-(\d\d)-(\d\d)(?:T(\d\d:\d\d))?[\d:.]*(?:Z|[+-]\d\d:\d\d)?/g;
const CLOCK = /\b\d{1,2}:\d\d\b/g;
const CODE = /\b[A-Z]{2,}[A-Z0-9]*(?:-[A-Z0-9]+)+\b/g;
const PLAIN = new RegExp(String.raw`(\p{Sc})?(?<![\p{L}\d_.])(${number})(?![\p{L}\d_])(?:\s*(million|thousand)\b)?(\s*%)?`, "giu");
// What a sentence can claim has happened. Each is shown only when the session holds that step.
const CLAIMS = {
  approved: /\b(?:approved|countersigned|authori[sz]ed|signed (?:\w+ )?off|go-ahead)\b(?!\s+(?:limits?|budgets?|amounts?|spending|maximum|fix(?:es)?|responses?|orders?|suppliers?|quantity|\d))/i,
  acted: /\b(?:ordered|purchased|bought|paid|booked|assigned|dispatched|shipped|in transit|on (?:its|the|their) way|carried out|gone ahead|went ahead|placed (?:\w+ )?order|order (?:\w+ ){0,3}(?:placed|sent|made|confirmed|submitted|went through))\b/i,
  delivered: /\b(?:delivered|arrived|received|restocked|replenished|came in|come in)\b(?!\s+(?:in|within)\b)/i,
  resolved: /\b(?:resolved|solved|proven|proved|sorted|taken care of|all set|(?:is|are|been|now|already|['’]s) (?:now |already )?(?:fixed|closed|done|complete|completed))\b/i,
};
/** Words that make it a rule, a plan or a denial, and not a claim. */
const NOT_CLAIMED = /\b(?:not|never|no|nobody|nothing|none|cannot|only|must|can|could|should|would|will|may|might|needs?|if|once|until|before|whether|unless|without|yet|await(?:s|ing)?|to be|decide)\b|n['’]t\b/i;
const MYSELF = /\b(?:I|we)\b(?!.*\b(?:cannot|not|never|only)\b)(?!.*n['’]t\b).*\b(?:approved?|countersign(?:ed)?|ordered|order|placed?|assigned?|closed?|paid|pay|booked?|resolved?|signed)\b/i;

/** Take every match of a pattern out of the text, and hand each to a function. */
function pull(text, pattern, use) {
  return text.replace(pattern, (...found) => { use(found); return " "; });
}

/** "12 a day" and "per week" are rates, not spans of time. */
const RATE = new RegExp(String.raw`(\d[\d,.]*(?:\s+[a-z]+)?)\s+an?\s+(?:${TIME})\b|\b(?:per|each|every)\s+(?:${TIME})\b`, "gi");

/** The spans of time, dates, clock times, codes and other numbers in a text. */
function figuresIn(text) {
  const seen = { spans: [], dates: [], clocks: [], codes: [], numbers: [] };
  let left = pull(text.replace(RATE, "$1 "), ISO, ([, month, day, clock]) => { seen.dates.push(`${Number(day)} ${MONTHS[Number(month) - 1]}`); if (clock) seen.clocks.push(clock); });
  left = pull(left, CODE, ([code]) => seen.codes.push(code));
  left = pull(left, DATE, ([, day, month, otherMonth, otherDay]) => seen.dates.push(`${Number(day ?? otherDay)} ${(month ?? otherMonth).toLowerCase().slice(0, 3)}`));
  left = pull(left, CLOCK, ([clock]) => seen.clocks.push(clock.padStart(5, "0")));
  left = pull(left, SPAN, ([, from, to, unit]) => seen.spans.push({ from: toNumber(from), to: to ? toNumber(to) : null, unit: unitOf(unit) }));
  pull(left, PLAIN, ([, money, value, scale, percent]) => (percent ? seen.codes.push(`${toNumber(value)}%`) : seen.numbers.push({ value: toNumber(value) * ({ million: 1e6, thousand: 1e3 }[scale?.toLowerCase()] ?? 1), marked: Boolean(money || scale) })));
  return seen;
}

function collect(text) {
  const { spans, dates, clocks, codes, numbers } = figuresIn(text);
  return {
    spans: new Set(spans.flatMap(({ from, to, unit }) => (to === null ? [`${from} ${unit}`] : [`${from} ${unit}`, `${to} ${unit}`, `${from}-${to} ${unit}`]))),
    dates: new Set(dates), clocks: new Set(clocks), codes: new Set(codes), numbers: new Set(numbers.map(({ value }) => value)),
  };
}
/** Numbers with what they count, such as "24 bags" and "6.3 °C". */
function measuresIn(text, units) {
  const names = units.map((unit) => unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/s$/i, "s?"));
  const pattern = new RegExp(`(?<![\\w.])(${number})\\s*(${["°\\s?[CF]", ...names].join("|")})(?!\\p{L})`, "giu");
  return [...text.matchAll(pattern)].map(([, value, unit]) => `${toNumber(value)} ${unit.toLowerCase().replace(/\s/g, "").replace(/s$/, "")}`);
}
const textOf = (source) => (typeof source === "string" ? source : JSON.stringify(source) ?? "");
const join = (...parts) => Object.fromEntries(["spans", "dates", "clocks", "codes", "numbers"].map((name) => [name, new Set(parts.flatMap((part) => [...part[name]]))]));

/**
 * Everything the records say, ready to compare with.
 * @param sources The records, as text or data.
 * @param quotes What the supplier itself quoted.
 * @param units What things are counted in, such as "bags", so that 4 days is never taken for 4 bags.
 * @param done The steps that were really taken: "approved", "acted", "delivered", "resolved".
 * @param fixes Each possible fix, with its own `quantity` if it has one. Its figures belong to it alone.
 */
export function knownFacts(sources, fixes = [], quotes = [], { units = [], done = [] } = {}) {
  const quoted = collect(quotes.map(textOf).join("\n"));
  const general = collect(sources.map(textOf).join("\n"));
  const own = fixes.map((fix) => ({ quantity: fix.quantity ?? null, facts: collect(textOf(fix)) }));
  return { ...join(general, quoted, ...own.map(({ facts }) => facts)), general: join(general, quoted), own, quoted, units, done: new Set(done), measures: new Set(measuresIn([...sources, ...fixes, ...quotes].map(textOf).join("\n"), units)) };
}
/** A sentence about one quantity can use only that fix's figures, not another's. */
function within(known, numbers) {
  const named = new Set(known.own.filter(({ quantity }) => quantity !== null && numbers.some(({ value }) => value === quantity)).map(({ quantity }) => quantity));
  return named.size === 1 ? join(known.general, ...known.own.filter(({ quantity }) => named.has(quantity)).map(({ facts }) => facts)) : known;
}

const same = (known, value) => [...known].some((fact) => Math.abs(fact - value) < 1e-9);

const QUOTED = /\b(?:supplier|vendor|seller)['’]?s?\s+(?:\w+\s+)?(?:price|quote|total|charge)|\bsupplier\s+(?:\w+\s+)?(?:charges?|quotes?|quoted|asks?)\b|\bquoted\b/i;
/** Small models sometimes slip into raised or lowered digits, which nobody can read. */
const GARBLED = /(?<![a-z\d])[\u2070-\u209c¹²³]/iu;

/** Why a sentence cannot be shown, or null. */
export function sentenceProblem(sentence, records) {
  if (MYSELF.test(sentence)) return "action";
  if (!NOT_CLAIMED.test(sentence) && Object.entries(CLAIMS).some(([step, pattern]) => !records.done.has(step) && pattern.test(sentence))) return "action";
  if (measuresIn(sentence, records.units).some((measure) => !records.measures.has(measure))) return "figure";
  if (GARBLED.test(sentence)) return "figure";
  const seen = figuresIn(sentence);
  const known = within(records, seen.numbers);
  if (seen.spans.some(({ from, to, unit }) => !known.spans.has(to === null ? `${from} ${unit}` : `${from}-${to} ${unit}`))) return "figure";
  if (seen.dates.some((date) => !known.dates.has(date)) || seen.clocks.some((clock) => !known.clocks.has(clock))) return "figure";
  if (seen.codes.some((code) => !known.codes.has(code))) return "figure";
  // A small bare number, such as "3 problems", is counting, not a record.
  if (seen.numbers.some(({ value, marked }) => !same(known.numbers, value) && (marked || value > 10 || !Number.isInteger(value)))) return "figure";
  // An estimate must not be passed off as the supplier's own price.
  if (QUOTED.test(sentence) && seen.numbers.some(({ value, marked }) => (marked || value >= 1000) && !same(records.quoted.numbers, value) && !/estimate/i.test(sentence))) return "figure";
  return null;
}

/**
 * The same answer with every sentence that fails the check left out. Lines stay as they are.
 * @returns {{ text: string, leftOut: string[], figures: number }} `figures` counts those that matched.
 */
export function checkAnswer(text, known) {
  const leftOut = [];
  let figures = 0;
  const lines = String(text).split("\n").map((line) => {
    const [, mark, rest] = /^(\s*(?:[-*]\s+|\d+[.)]\s+|#{1,6}\s+)?)(.*)$/.exec(line);
    const kept = (rest.match(/.+?(?:[.!?]["')\]*]*(?=\s+\S)|$)/g) ?? []).filter((sentence) => {
      if (sentenceProblem(sentence, known)) { leftOut.push(sentence.trim()); return false; }
      const seen = figuresIn(sentence);
      figures += seen.spans.length + seen.dates.length + seen.codes.length + seen.numbers.filter(({ value }) => same(known.numbers, value)).length;
      return true;
    }).join("").trim();
    return kept ? mark + kept : rest.trim() ? null : line;
  }).filter((line) => line !== null);
  return { text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), leftOut, figures };
}
