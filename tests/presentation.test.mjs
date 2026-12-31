import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePresentation, moveSection, partOfSpeechLabel } from '../src/hover/presentation.js';
import { validatedSettings, dictionaryMessages } from '../src/hover/settings.js';
import { normalizeDictionary } from '../src/hover/core.js';
test('legacy settings default to expanded dictionary sections with hidden context', () => {
    const p = validatedSettings({ enabled: true }).presentation;
    assert.deepEqual(
        p.filter((s) => s.visible).map((s) => s.id),
        ['senses', 'otherSenses', 'collocations', 'examples']
    );
    assert.equal(p.find((s) => s.id === 'context').visible, false);
});
test('custom order and hidden choices survive normalization, unknown duplicates do not', () => {
    const p = normalizePresentation([
        { id: 'examples', visible: false },
        { id: 'context', visible: true },
        { id: 'examples', visible: true },
        { id: 'bad' },
    ]);
    assert.deepEqual(
        p.slice(0, 2).map((s) => [s.id, s.visible]),
        [
            ['examples', false],
            ['context', true],
        ]
    );
    assert.equal(p.length, 5);
    assert.deepEqual(normalizePresentation(JSON.parse(JSON.stringify(p))), p);
    assert.equal(moveSection(p, 1, -1)[0].id, 'context');
    assert.deepEqual(moveSection(p, 0, -1), p);
    assert.equal(
        normalizePresentation(p.map((s) => ({ ...s, visible: false }))).some((s) => s.visible),
        false
    );
});
test('other grammatical uses survive normalization while ordinary API omissions stay empty', () => {
    const query = { word: 'record', to: 'zh_cn', provider: 'test', context: 'a record' };
    const base = { senses: [{ definition: '记录', partOfSpeech: '名词' }] };
    assert.deepEqual(normalizeDictionary(base, query).otherSenses, []);
    assert.deepEqual(
        normalizeDictionary({ ...base, otherSenses: [{ partOfSpeech: '动词', definition: '记录；录制' }] }, query)
            .otherSenses,
        [{ word: 'record', definition: '记录；录制', partOfSpeech: '动词', relation: 'same-word' }]
    );
    assert.match(dictionaryMessages(query)[0].content, /otherSenses/);
});

test('derived forms keep the English word, bilingual POS, relation and Chinese meaning', () => {
    const r = normalizeDictionary(
        {
            senses: [{ definition: '计算' }],
            otherSenses: [{ word: 'calculation', partOfSpeech: 'noun', definition: '计算', relation: 'derived' }],
        },
        { word: 'calculate', to: 'zh_cn', provider: 'test' }
    );
    assert.deepEqual(r.otherSenses[0], {
        word: 'calculation',
        partOfSpeech: 'noun',
        definition: '计算',
        relation: 'derived',
    });
    assert.equal(partOfSpeechLabel('动词'), 'verb（动词）');
    assert.equal(partOfSpeechLabel('noun'), 'noun（名词）');
});
