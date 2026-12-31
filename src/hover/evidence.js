// Protect recognizable math spans before translation. Unknown/missing glyphs
// are never reconstructed by a language model; the original visible crop is
// shown alongside markers in the popup and is kept only in memory.
export function protectFormulas(context) {
    const formulas = [];
    const pattern =
        /[\p{L}\p{N}_^(){}.,]+(?:\s*[=±×÷≤≥≠≈∝]\s*[\p{L}\p{N}_^(){}.,+\-−]+)+|[∑∫√][\p{L}\p{N}_^(){}+\-−]*|(?<!\p{L})[α-ωΑ-Ω](?:[_^][\p{L}\p{N}]+)?(?!\p{L})|\ufffd[\ufffd\s]*|\uFFF9/gu;
    const text = String(context || '').replace(pattern, (original) => {
        const suffix = original.match(/[.,;:]+$/u)?.[0] || '';
        const marker = `⟦原式${formulas.length + 1}⟧`;
        formulas.push({
            marker,
            original:
                original === '\uFFF9'
                    ? '未可靠识别区域，请对照原图'
                    : original.slice(0, original.length - suffix.length),
        });
        return marker + suffix;
    });
    return { context: text, formulas };
}

export function missingFormulaMarkers(context, translation) {
    return [...String(context).matchAll(/⟦原式\d+⟧/gu)]
        .map((m) => m[0])
        .filter((m) => !String(translation).includes(m));
}

export async function attachEvidence(frame, target) {
    let marked = target.context;
    for (const position of [...(target.contextGaps || [])].sort((a, b) => b - a))
        if (position >= 0 && position <= marked.length)
            marked = marked.slice(0, position) + '\uFFF9 ' + marked.slice(position);
    const { context, formulas } = protectFormulas(marked);
    const rect = target.contextRect;
    if (!rect || !frame.base64) return { ...target, context, formulas };
    const image = new Image();
    image.src = `data:image/png;base64,${frame.base64}`;
    await image.decode();
    const x = Math.max(0, Math.floor(rect.x - 5)),
        y = Math.max(0, Math.floor(rect.y - 5));
    const width = Math.min(image.width - x, Math.ceil(rect.width + 10));
    const height = Math.min(image.height - y, Math.ceil(rect.height + 10));
    if (width <= 0 || height <= 0) return { ...target, context, formulas };
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(image, x, y, width, height, 0, 0, width, height);
    return {
        ...target,
        context,
        formulas,
        originalContext: target.context,
        sourceImage: canvas.toDataURL('image/png'),
    };
}
