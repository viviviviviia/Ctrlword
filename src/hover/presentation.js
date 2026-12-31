export const POPUP_SECTIONS = Object.freeze([
    { id: 'senses', label: '单词释义', visible: true },
    { id: 'otherSenses', label: '其他词性与派生词', visible: true },
    { id: 'collocations', label: '常见搭配', visible: true },
    { id: 'examples', label: '例句', visible: true },
    { id: 'context', label: '当前语境', visible: false },
]);
export function normalizePresentation(value) {
    const result = [],
        seen = new Set();
    for (const item of Array.isArray(value) ? value : []) {
        const section = POPUP_SECTIONS.find((section) => section.id === item?.id);
        if (!section || seen.has(section.id)) continue;
        seen.add(section.id);
        result.push({ ...section, visible: typeof item.visible === 'boolean' ? item.visible : section.visible });
    }
    return [...result, ...POPUP_SECTIONS.filter((section) => !seen.has(section.id)).map((section) => ({ ...section }))];
}
export function moveSection(value, index, direction) {
    const sections = normalizePresentation(value),
        next = index + direction;
    if (index >= 0 && index < sections.length && next >= 0 && next < sections.length)
        [sections[index], sections[next]] = [sections[next], sections[index]];
    return sections;
}
export function partOfSpeechLabel(value) {
    const label = typeof value === 'string' ? value.trim() : '';
    const groups = [
        [['n', 'n.', 'noun', '名词'], 'noun（名词）'],
        [['v', 'v.', 'verb', '动词'], 'verb（动词）'],
        [['vt', 'vt.', 'transitive verb', '及物动词'], 'transitive verb（及物动词）'],
        [['vi', 'vi.', 'intransitive verb', '不及物动词'], 'intransitive verb（不及物动词）'],
        [['adj', 'adj.', 'adjective', '形容词'], 'adjective（形容词）'],
        [['adv', 'adv.', 'adverb', '副词'], 'adverb（副词）'],
        [['pron', 'pron.', 'pronoun', '代词'], 'pronoun（代词）'],
        [['prep', 'prep.', 'preposition', '介词'], 'preposition（介词）'],
        [['conj', 'conj.', 'conjunction', '连词'], 'conjunction（连词）'],
        [['interj', 'interj.', 'interjection', '感叹词'], 'interjection（感叹词）'],
        [['det', 'det.', 'determiner', '限定词'], 'determiner（限定词）'],
    ];
    return groups.find(([keys]) => keys.includes(label.toLowerCase()))?.[1] || label;
}
