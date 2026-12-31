// Lexical evidence only helps repair line wrapping. Unknown scientific words
// remain valid lookup targets; this is never a vocabulary allowlist.
let words = new Set([
    'calculation',
    'literature',
    'result',
    'confirmed',
    'confirm',
    'observed',
    'existence',
    'mass',
    'dependent',
    'state',
    'of',
    'the',
    'art',
    'spin',
    'orbit',
    'wave',
    'function',
    'energy',
    'momentum',
    'potential',
    'quantum',
    'field',
    'theory',
]);
export function setLexicon(items) {
    words = new Set([...words, ...items.map((w) => w.toLowerCase())]);
}
export function knownWord(word) {
    return words.has(word.toLowerCase());
}
let loading;
export function loadLexicon() {
    return (loading ??= fetch('/lexicon-en.json')
        .then((r) => {
            if (!r.ok) throw new Error('Lexicon unavailable');
            return r.json();
        })
        .then(setLexicon)
        .catch(() => {}));
}
const PREFIX = /^(?:anti|non|self|well|open|hidden|heavy|light|spin|color|colour|low|high|first|second|third)$/iu;
export function joinWrapped(head, tail) {
    const left = head.match(/([\p{Script=Latin}]+)$/u)?.[1] || head;
    const right = tail.match(/^([\p{Script=Latin}]+)/u)?.[1] || tail;
    // A known whole word wins (including capitalized Calcu-/lation).
    if (knownWord(head + right)) return head + tail;
    const keep =
        head.includes('-') ||
        tail.includes('-') ||
        left.length === 1 ||
        right.length === 1 ||
        (knownWord(left) && knownWord(right)) ||
        PREFIX.test(left) ||
        /^\p{Lu}/u.test(left);
    return head + (keep ? '-' : '') + tail;
}
