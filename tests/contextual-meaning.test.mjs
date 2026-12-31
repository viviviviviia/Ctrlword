import test from 'node:test';
import assert from 'node:assert/strict';
import { createContextReader } from '../src/hover/recognition.js';
import { dictionaryCacheKey } from '../src/hover/core.js';
import { dictionaryMessages } from '../src/hover/settings.js';
import { readingContext } from '../src/hover/context.js';
const target = { word: 'state', rect: { x: 80, y: 30, width: 40, height: 18 }, context: 'state' };
function frame(text) {
    let x = 20;
    return {
        point: { x: 90, y: 38 },
        captureRect: { x: 0, y: 0, width: 800, height: 200 },
        words: text.split(' ').map((text) => {
            const w = { text, rect: { x, y: 30, width: text.length * 6, height: 18 } };
            x += w.rect.width + 5;
            return w;
        }),
    };
}
test('deferred reader obtains article context without replacing the queried word', async () => {
    const f = frame('The state has a measured mass.');
    const reader = createContextReader({ capture: async () => f });
    const result = await reader(1, target, new AbortController().signal);
    assert.equal(result.word, 'state');
    assert.match(result.context, /measured mass/);
    assert.equal(result.contextReady, true);
    assert.equal(result.rect, target.rect);
    assert.match(result.surroundingContext, /measured mass/);
});
test('unrelated background words are never passed off as context for the selected word', async () => {
    const reader = createContextReader({ capture: async () => frame('The sample has a measured mass.') });
    assert.equal(await reader(1, target, new AbortController().signal), null);
});
test('minor OCR spelling differences on the same physical word retain article context', async () => {
    const f = frame('The repilsive interaction prevents binding.');
    f.point = { x: 65, y: 38 };
    const queried = { word: "repi'sive", rect: { x: 43, y: 30, width: 54, height: 18 } };
    const reader = createContextReader({ capture: async () => f });
    const result = await reader(1, queried, new AbortController().signal);
    assert.equal(result.word, queried.word);
    assert.match(result.context, /interaction prevents binding/);
});
test('similar spelling at a different physical word cannot supply article context', async () => {
    const f = frame('The repilsive interaction prevents binding.');
    f.point = { x: 65, y: 38 };
    const queried = { word: "repi'sive", rect: { x: 120, y: 30, width: 54, height: 18 } };
    const reader = createContextReader({ capture: async () => f });
    assert.equal(await reader(1, queried, new AbortController().signal), null);
});
test('closing during context recognition discards the result', async () => {
    const controller = new AbortController();
    const reader = createContextReader({
        capture: async () => {
            controller.abort();
            return frame('The state has a mass.');
        },
    });
    await assert.rejects(reader(1, target, controller.signal), /Cancelled/);
});
test('same sentence in different article passages cannot share a cached sense', () => {
    const a = {
        word: 'state',
        context: 'The state is stable.',
        surroundingContext: 'A bound quantum state has a mass.',
        provider: 'deepseek',
        to: 'zh_cn',
    };
    const b = { ...a, surroundingContext: 'The state government administers this territory.' };
    assert.notEqual(dictionaryCacheKey(a), dictionaryCacheKey(b));
    assert.equal(JSON.parse(dictionaryMessages(a)[1].content).surroundingContext, a.surroundingContext);
    assert.match(dictionaryMessages(a)[0].content, /not a textbook/);
});
test('a narrow repeated PDF gutter keeps the neighbouring article column out of the meaning', () => {
    const words = [];
    for (let line = 0; line < 3; line++) {
        for (const [text, x, width] of [
            ['The', 0, 36],
            ['color', 46, 52],
            ['interaction.', 110, 100],
            ['Unrelated-column.', 240, 180],
        ])
            words.push({ text, rect: { x, y: line * 32, width, height: 23 } });
    }
    const result = readingContext(words, 1);
    assert.match(result.surroundingContext, /color interaction/);
    assert.doesNotMatch(result.context, /Unrelated/);
    assert.doesNotMatch(result.surroundingContext, /Unrelated/);
});
