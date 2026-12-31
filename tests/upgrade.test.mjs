import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { joinWrapped, setLexicon } from '../src/hover/lexicon.js';
import { cleanWord, chooseTarget, dictionaryCacheKey } from '../src/hover/core.js';
import { protectFormulas, missingFormulaMarkers } from '../src/hover/evidence.js';
import { createRecognizer } from '../src/hover/recognition.js';

test('different original formulas cannot share a cached translation', () => {
    const query = { word: 'mass', context: 'The mass follows ⟦原式1⟧.', to: 'zh_cn', provider: 'deepseek' };
    assert.notEqual(
        dictionaryCacheKey({ ...query, formulas: [{ marker: '⟦原式1⟧', original: 'E = mc²' }] }),
        dictionaryCacheKey({ ...query, formulas: [{ marker: '⟦原式1⟧', original: 'p = mv' }] })
    );
});

test('lexical wrap repair keeps compounds and rejoins known words including capitalized ones', () => {
    setLexicon(JSON.parse(fs.readFileSync(new URL('../public/lexicon-en.json', import.meta.url))));
    assert.equal(joinWrapped('calcu', 'lation'), 'calculation');
    assert.equal(joinWrapped('Calcu', 'lation'), 'Calculation');
    assert.equal(joinWrapped('mass', 'dependent'), 'mass-dependent');
    assert.equal(joinWrapped('state-of', 'the-art'), 'state-of-the-art');
    assert.equal(joinWrapped('a-b', 'c'), 'a-b-c');
    assert.equal(cleanWord('tetraquark'), 'tetraquark');
    assert.equal(cleanWord('calculation121'), null);
    assert.equal(cleanWord('literature1421'), null);
    assert.equal(cleanWord('Zc4430'), 'Zc4430');
});
test('formula placeholders survive the dictionary contract and omissions are detectable', () => {
    const value = protectFormulas('The relation E = mc^2 determines the mass with ψ.');
    assert.equal(value.formulas.length, 2);
    assert.ok(value.context.includes('⟦原式1⟧'));
    assert.deepEqual(missingFormulaMarkers(value.context, '关系 ⟦原式1⟧ 决定质量，含 ⟦原式2⟧。'), []);
    assert.deepEqual(missingFormulaMarkers(value.context, '关系决定质量。'), ['⟦原式1⟧', '⟦原式2⟧']);
    assert.equal(protectFormulas('Ordinary scientific prose.').formulas.length, 0);
});
test('Tesseract fallback remains reachable with context disabled and does not send context', async () => {
    let count = 0;
    const frame = { words: [], point: { x: 50, y: 35 }, captureRect: { x: 0, y: 0, width: 400, height: 100 } };
    const recognize = createRecognizer({
        capture: async () => frame,
        fallback: async () => {
            count++;
            return [{ text: 'tetraquark', line: 0, rect: { x: 20, y: 20, width: 100, height: 20 } }];
        },
    });
    const target = await recognize(1, { expandContext: false, ocrEngine: 'tesseract' }, new AbortController().signal);
    assert.equal(target.word, 'tetraquark');
    assert.equal(target.context, '');
    assert.equal(count, 1);
});
test('low-confidence garbage never becomes a translation target', () => {
    const target = chooseTarget(
        [{ text: 'cxprcwscd', confidence: 0.32, line: 0, rect: { x: 10, y: 10, width: 100, height: 20 } }],
        { x: 30, y: 20 }
    );
    assert.equal(target, null);
});
test('query-history migration preserves legacy tables and imports successful cached lookups', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(fs.readFileSync(new URL('../src-tauri/migrations/001_ctrlhoverdict.sql', import.meta.url), 'utf8'));
    db.exec("CREATE TABLE history(text TEXT); INSERT INTO history VALUES('original');");
    db.prepare('INSERT INTO chd_cache VALUES(?,?,?)').run(
        'key',
        JSON.stringify({ word: 'mass', context: 'original context' }),
        123
    );
    db.exec(fs.readFileSync(new URL('../src-tauri/migrations/002_query_history.sql', import.meta.url), 'utf8'));
    assert.equal(db.prepare('SELECT word FROM chd_query_history').get().word, 'mass');
    assert.equal(db.prepare('SELECT text FROM history').get().text, 'original');
    assert.equal(db.prepare('SELECT count(*) AS n FROM chd_cache').get().n, 1);
    db.close();
});

function clauseRow(text, y = 20) {
    let x = 20;
    return text.split(' ').map((text) => {
        const width = text.length * 8;
        const word = { text, rect: { x, y, width, height: 20 } };
        x += width + 4;
        return word;
    });
}
test('runtime clause ends at commas and excludes the following sentence', () => {
    const words = clauseRow('A prior result, the mass-dependent calculation agrees, while another model fails.');
    const w = words.find((w) => w.text === 'mass-dependent');
    const result = chooseTarget(words, { x: w.rect.x + 5, y: 25 }, { x: 0, y: 0 }, { clause: true });
    assert.equal(result.word, 'mass-dependent');
    assert.equal(result.context, 'the mass-dependent calculation agrees,');
});
test('runtime clause does not absorb the next displayed formula', () => {
    const words = [...clauseRow('As usual, we use the trick'), ...clauseRow('S1.S2 = formula', 65)];
    const result = chooseTarget(words, { x: 130, y: 25 }, { x: 0, y: 0 }, { clause: true });
    assert.equal(result.context, 'we use the trick');
});
test('wrapped multi-part compound is selected from either printed line', () => {
    const words = [...clauseRow('The one-gluon-', 20), ...clauseRow('exchange approximation.', 46)];
    for (const w of words.filter((w) => ['one-gluon-', 'exchange'].includes(w.text))) {
        const r = chooseTarget(words, { x: w.rect.x + 5, y: w.rect.y + 5 }, { x: 0, y: 0 }, { clause: true });
        assert.equal(r.word, 'one-gluon-exchange');
    }
});

test('high DPI prose rows remain separate in runtime fragments', () => {
    const words = [
        { text: 'The', rect: { x: 20, y: 154, width: 60, height: 48 } },
        { text: 'smeared', rect: { x: 100, y: 154, width: 120, height: 48 } },
        { text: 'function', rect: { x: 240, y: 154, width: 140, height: 48 } },
        { text: 'usual,', rect: { x: 20, y: 199, width: 90, height: 38 } },
        { text: 'we', rect: { x: 130, y: 198, width: 40, height: 38 } },
        { text: 'continue', rect: { x: 190, y: 197, width: 130, height: 38 } },
    ];
    const result = chooseTarget(words, { x: 150, y: 180 }, { x: 0, y: 0, width: 800, height: 400 }, { clause: true });
    assert.equal(result.context, 'The smeared function');
});

test('padded OCR boxes do not steal a lookup below the preceding line', () => {
    const upper = { text: 'correlations', rect: { x: 94, y: 8, width: 90, height: 24 } };
    const lower = { text: 'multiquark', rect: { x: 97, y: 30, width: 86, height: 23 } };
    assert.equal(chooseTarget([upper, lower], { x: 120, y: 32 }).word, 'correlations');
    assert.equal(chooseTarget([upper, lower], { x: 120, y: 43 }).word, 'multiquark');
});
