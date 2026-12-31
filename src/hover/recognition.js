import { chooseTarget } from './core.js';

// The optional Tesseract pass costs one to three seconds. Only run it when the
// Windows sentence is visibly unusable; a merely uncertain (formula-gap) frame
// must not delay the popup.
export function contextLooksBroken(word, context) {
    const text = String(context || '').trim();
    if (text.length < 24) return true;
    if (text.includes('\ufffd')) return true;
    const han = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/gu) || []).length;
    const latin = (text.match(/[A-Za-z]/gu) || []).length;
    // A Latin term never sits in a sentence full of Han lookalikes (Y→丫, P→尸).
    if (/^[\p{Script=Latin}\p{M}\p{N}.'\-‐‑]+$/u.test(word)) return han > 0 || latin < 8;
    return latin > han * 4;
}

export function createRecognizer({ capture, fallback, enrich = async (_frame, target) => target }) {
    return async (id, settings, signal) => {
        // Fast word identification is independent of whether context is shown.
        const wordOnly = true;
        let contextReady = false;
        let frame = await capture(id, Boolean(settings.expandContext), false, wordOnly);
        if (signal.aborted) throw new Error('Cancelled');
        let target = chooseTarget(frame.words, frame.point, frame.captureRect, { clause: true });
        const clipped = (hit, boundary) =>
            hit && (hit.rect.x <= boundary.x + 2 || hit.rect.x + hit.rect.width >= boundary.x + boundary.width - 2);
        // Keep the user's 100x40 base crop. Expand only when that crop misses or
        // truncates the word, even when sentence translation is disabled.
        if (!settings.expandContext && (!target || clipped(target, frame.captureRect))) {
            frame = await capture(id, true);
            contextReady = true;
            if (signal.aborted) throw new Error('Cancelled');
            target = chooseTarget(frame.words, frame.point, frame.captureRect, { clause: true });
        }
        // A rare clipped wrap or an unusually tall line gets the old full-height
        // frame. Ordinary words and clauses use one short horizontal band.
        const verticalClip =
            target &&
            (target.rect.y <= frame.captureRect.y + 2 ||
                target.rect.y + target.rect.height >= frame.captureRect.y + frame.captureRect.height - 2);
        // A row-initial token can be the second half of a distant wrapped word.
        // Confirm it with the full-width frame, even if it is itself a valid word
        // (e.g. "exchange" after "one-gluon-").
        const local = target && { x: target.rect.x - frame.captureRect.x, y: target.rect.y - frame.captureRect.y };
        const rowInitial =
            target &&
            frame.captureRect.width > 200 &&
            !frame.words.some((entry) => {
                const gap = local.x - entry.rect.x - entry.rect.width;
                const rowDistance = Math.abs(entry.rect.y + entry.rect.height / 2 - local.y - target.rect.height / 2);
                return (
                    gap >= -2 &&
                    gap <= Math.max(12, target.rect.height * 0.9) &&
                    rowDistance < target.rect.height * 0.55
                );
            });
        if (!target || verticalClip || rowInitial) {
            frame = await capture(id, true, true);
            contextReady = true;
            if (signal.aborted) throw new Error('Cancelled');
            target = chooseTarget(frame.words, frame.point, frame.captureRect, { clause: true });
        }
        if (
            !target &&
            settings.ocrEngine !== 'system' &&
            ['auto', 'en-US', 'zh-Hans-CN'].includes(settings.ocrLanguage || 'auto')
        ) {
            const words = await fallback(frame, settings.ocrLanguage);
            if (signal.aborted) throw new Error('Cancelled');
            frame = { ...frame, words };
            target = chooseTarget(words, frame.point, frame.captureRect, { clause: true });
        }
        if (signal.aborted) throw new Error('Cancelled');
        if (!target) return null;
        const { rect } = target,
            boundary = frame.captureRect;
        // Do not send a cropped word fragment to a paid API.
        if (rect.x <= boundary.x + 1 || rect.x + rect.width >= boundary.x + boundary.width - 1) return null;
        if (!settings.expandContext)
            return { ...target, context: '', surroundingContext: '', contextIncomplete: false };
        if (contextReady)
            target = chooseTarget(frame.words, frame.point, frame.captureRect, { clause: false }) || target;
        return enrich(frame, { ...target, contextReady, contextQuality: contextReady ? 'article' : 'fragment' });
    };
}

// Deferred OCR uses the saved pre-popup pixels, never a live recapture.
export function createContextReader({ capture, enrich = async (_frame, target) => target }) {
    return async (id, target, signal) => {
        if (signal.aborted) throw new Error('Cancelled');
        const frame = await capture(id);
        if (signal.aborted) throw new Error('Cancelled');
        const same = (word) => word?.toLocaleLowerCase() === target.word.toLocaleLowerCase();
        // Two OCR scales can disagree slightly about the very same glyphs.
        // Keep the original queried word, but retain its article context when
        // both the spelling and the physical word box agree closely.
        const matches = (candidate) => {
            if (same(candidate?.word)) return true;
            if (!candidate?.word || Math.min(candidate.word.length, target.word.length) < 5) return false;
            const a = candidate.rect,
                b = target.rect;
            const overlap =
                Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
                Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
            if (overlap / Math.min(a.width * a.height, b.width * b.height) < 0.75) return false;
            const left = candidate.word.toLocaleLowerCase(),
                right = target.word.toLocaleLowerCase();
            let row = Array.from({ length: right.length + 1 }, (_, i) => i);
            for (let i = 0; i < left.length; i++) {
                const next = [i + 1];
                for (let j = 0; j < right.length; j++)
                    next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(left[i] !== right[j])));
                row = next;
            }
            return row[right.length] <= Math.min(2, Math.floor(right.length / 4));
        };
        let found = chooseTarget(frame.words, frame.point, frame.captureRect, { clause: false });
        if (!matches(found)) {
            found = frame.words.flatMap((entry) => {
                const centre = {
                    x: entry.rect.x + frame.captureRect.x + entry.rect.width / 2,
                    y: entry.rect.y + frame.captureRect.y + entry.rect.height / 2,
                };
                if (
                    Math.abs(centre.x - target.rect.x - target.rect.width / 2) > target.rect.width + 24 ||
                    Math.abs(centre.y - target.rect.y - target.rect.height / 2) > target.rect.height + 12
                )
                    return [];
                const candidate = chooseTarget(frame.words, centre, frame.captureRect, { clause: false });
                return matches(candidate) ? [candidate] : [];
            })[0];
        }
        if (!found?.context || !matches(found)) return null;
        const contextual = await enrich(frame, {
            ...found,
            word: target.word,
            rect: target.rect,
            contextReady: true,
            contextQuality: 'article',
        });
        if (signal.aborted) throw new Error('Cancelled');
        return contextual;
    };
}
