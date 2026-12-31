import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { listen } from '@tauri-apps/api/event';
import { writeText } from '@tauri-apps/api/clipboard';
import { store } from '../../utils/store';
import { lookupDictionary, providerList } from '../../hover/adapters';
import { recognizeTarget, recognizeContext } from '../../hover/ocr';
import { loadLexicon } from '../../hover/lexicon';
import { missingFormulaMarkers } from '../../hover/evidence';
import { FiVolume2, FiBookmark, FiCopy, FiRefreshCw, FiX } from 'react-icons/fi';
import { validatedSettings, friendlyError } from '../../hover/settings';
import { saveWord, recordQuery } from '../../hover/storage';
import { usePronunciation } from '../../hover/usePronunciation';
import { useConfig } from '../../hooks';
import { normalizePresentation, partOfSpeechLabel } from '../../hover/presentation';
import './style.css';

export default function Hover() {
    const [view, setView] = useState(null),
        [providers, setProviders] = useState([]),
        [notice, setNotice] = useState(''),
        [layoutVersion, setLayoutVersion] = useState(0);
    const current = useRef(null),
        controller = useRef(null),
        card = useRef(null),
        drag = useRef(null);
    const speak = usePronunciation();
    const [popupSettings] = useConfig('hover_settings', {});
    const presentation = normalizePresentation(popupSettings?.presentation);
    async function translate(target, id, settings, provider, force = false) {
        controller.current?.abort();
        const task = new AbortController();
        controller.current = task;
        current.current = { target, id, settings, provider };
        setView({
            id,
            target,
            provider,
            loading: true,
            data: null,
            error: '',
            failures: [],
            contextStatus:
                settings.expandContext && !target.contextReady ? 'reading' : target.contextReady ? 'ready' : 'off',
        });
        setNotice('');
        try {
            if (settings.expandContext && !target.contextReady) {
                let article = null;
                try {
                    article = await recognizeContext(id, target, task.signal);
                } catch (error) {
                    if (task.signal.aborted || /cancel/iu.test(String(error))) throw error;
                }
                if (task.signal.aborted) return;
                if (article) target = article;
                else setNotice('仅识别到局部语境，释义可能不够贴合文章');
                current.current = { target, id, settings, provider };
                setView((value) =>
                    value?.id === id ? { ...value, target, contextStatus: article ? 'ready' : 'partial' } : value
                );
            }
            if (task.signal.aborted) return;
            const result = await lookupDictionary(target, settings, {
                sessionId: id,
                signal: task.signal,
                provider,
                force,
                onProvider: (provider, failures) => {
                    if (!task.signal.aborted)
                        setView((value) => (value?.id === id ? { ...value, provider, failures, data: null } : value));
                },
                onPartial: (data) => {
                    if (!task.signal.aborted) {
                        if (data.senses?.length) void invoke('hover_timing', { id, phase: 'firstDefinitionMs' });
                        setView((value) => (value?.id === id ? { ...value, data } : value));
                    }
                },
            });
            if (!task.signal.aborted) void invoke('hover_timing', { id, phase: 'firstDefinitionMs' });
            if (!task.signal.aborted) void invoke('hover_timing', { id, phase: 'completeMs' });
            if (!task.signal.aborted)
                setView((value) =>
                    value?.id === id ? { ...value, data: result, provider: result.provider, loading: false } : value
                );
            if (!task.signal.aborted)
                void recordQuery(result).catch(() => {
                    if (!task.signal.aborted) setNotice('查询记录暂未保存');
                });
        } catch (error) {
            if (!task.signal.aborted && !/cancel/iu.test(String(error)))
                setView((value) =>
                    value?.id === id ? { ...value, loading: false, error: friendlyError(error) } : value
                );
        }
    }
    useEffect(() => {
        void loadLexicon();
        let disposed = false,
            processing = false,
            latest = null;
        const unsubscribers = [];
        const cancel = () => {
            latest = null;
            controller.current?.abort();
            current.current = null;
            setView(null);
            setNotice('');
        };
        const process = async (payload) => {
            if (disposed) return;
            if (processing) {
                void invoke('hover_trace', { message: `busy ${payload.id}` }).catch(() => {});
                controller.current?.abort();
                latest = payload;
                return;
            }
            processing = true;
            const task = new AbortController();
            controller.current?.abort();
            controller.current = task;
            const trace = (message) => void invoke('hover_trace', { message }).catch(() => {});
            trace(`probe ${payload.id}`);
            try {
                const settings = validatedSettings((await store.get('hover_settings')) || {});
                if (!settings.enabled || task.signal.aborted) return;
                const target = await recognizeTarget(payload.id, settings, task.signal);
                trace(`target ${target ? 'hit' : 'none'} ${payload.id}`);
                if (!target || task.signal.aborted || disposed) return;
                if (!(await invoke('hover_target', { id: payload.id, rect: target.rect }))) return;
                // Recognition is finished before any window or translation request is started.
                void translate(target, payload.id, settings, settings.provider);
            } catch (error) {
                trace(`error ${String(error)} ${payload.id}`);
                /* Empty, invalid, stale or failed OCR stays silent and does not call an API. */
            } finally {
                trace(`done ${payload.id}`);
                processing = false;
                if (latest && !disposed) {
                    const next = latest;
                    latest = null;
                    void process(next);
                }
            }
        };
        (async () => {
            const add = async (name, callback) => {
                const unlisten = await listen(name, callback);
                if (disposed) unlisten();
                else unsubscribers.push(unlisten);
            };
            await add('chd:cancel', cancel);
            await add('chd:probe', (event) => {
                void process(event.payload);
            });
            if (disposed) return;
            setProviders(await providerList());
            if (!disposed) await invoke('hover_ready');
        })();
        return () => {
            disposed = true;
            cancel();
            unsubscribers.forEach((unlisten) => unlisten());
        };
    }, []);
    useEffect(() => {
        if (!view || !card.current) return;
        let frame;
        let previousHeight;
        const show = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const element = card.current;
                if (!element) return;
                // The card is constrained by the current viewport. Measure its natural
                // contents instead, otherwise the initial loading window caps all later
                // streamed results and ResizeObserver cannot grow it again.
                const height = Math.ceil(
                    [...element.children].reduce(
                        (total, child) => total + (child.tagName === 'MAIN' ? child.scrollHeight : child.offsetHeight),
                        2
                    )
                );
                const boundedHeight = Math.max(130, Math.min(620, height));
                if (boundedHeight === previousHeight) return;
                previousHeight = boundedHeight;
                void invoke('hover_show', { id: view.id, height: boundedHeight }).catch(() => {});
            });
        };
        const observer = new ResizeObserver(show);
        for (const child of card.current.children) observer.observe(child);
        show();
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [view?.id, view?.data, view?.loading, view?.error, notice, layoutVersion, popupSettings]);
    async function action(fn) {
        try {
            await fn();
        } catch (error) {
            setNotice(friendlyError(error));
        }
    }
    // The popup never takes focus, so moving it is plain pointer tracking: the
    // native side keeps the outer corner from the first click and applies the
    // offset in physical pixels.
    function startDrag(event) {
        if (event.button !== 0) return;
        if (event.target.closest?.('button, a, input, select, textarea')) return;
        drag.current = { x: event.screenX, y: event.screenY };
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            /* Pointer capture is best effort. */
        }
        void invoke('hover_popup_drag_begin').catch(() => {
            drag.current = null;
        });
    }
    function moveDrag(event) {
        const start = drag.current;
        if (!start) return;
        const scale = window.devicePixelRatio || 1;
        void invoke('hover_popup_drag_move', {
            dx: (event.screenX - start.x) * scale,
            dy: (event.screenY - start.y) * scale,
        }).catch(() => {});
    }
    function endDrag() {
        if (!drag.current) return;
        drag.current = null;
        void invoke('hover_popup_drag_end').catch(() => {});
    }
    if (!view) return null;
    const data = view.data;
    const senses = Array.isArray(data?.senses)
        ? data.senses.filter((item) => typeof item?.definition === 'string')
        : [];
    const examples = Array.isArray(data?.examples)
        ? data.examples.filter((item) => typeof item?.text === 'string')
        : [];
    const collocations = Array.isArray(data?.collocations)
        ? data.collocations.filter((item) => typeof item?.text === 'string')
        : [];
    const copy = () =>
        writeText(
            [
                view.target.word,
                ...senses.map((item) => `${item.partOfSpeech || ''} ${item.definition}`),
                ...examples.map((item) => `${item.text}\n${item.translation || ''}`),
            ].join('\n')
        );
    const retry = (provider) => {
        const item = current.current;
        if (item) void translate(item.target, item.id, item.settings, provider, true);
    };

    const contextTranslation = typeof data?.contextTranslation === 'string' ? data.contextTranslation : '';
    const formulaMissing =
        contextTranslation && missingFormulaMarkers(view.target.context, data.contextTranslation).length > 0;
    const hasEvidence = view.target.formulas?.length > 0 || view.target.contextUncertain;
    const renderSections = {
        senses: (
            <section
                className='chd-section'
                aria-label='单词释义'
            >
                {senses.length > 0 &&
                    view.contextStatus === 'ready' &&
                    ['deepseek', 'openai', 'ollama'].includes(view.provider?.split('@')[0]) && <h2>文中释义</h2>}
                {senses.map((item, index) => (
                    <div
                        className='chd-sense'
                        key={index}
                    >
                        <span>{partOfSpeechLabel(item.partOfSpeech)}</span>
                        <p>{item.definition}</p>
                    </div>
                ))}
            </section>
        ),
        otherSenses: Array.isArray(data?.otherSenses) &&
            data.otherSenses.some((item) => typeof item?.definition === 'string') && (
                <section className='chd-section'>
                    <h2>其他词性与派生词</h2>
                    {data.otherSenses
                        .filter((item) => typeof item?.definition === 'string')
                        .map((item, index) => (
                            <div
                                className='chd-related'
                                key={index}
                            >
                                <strong>{typeof item.word === 'string' ? item.word : view.target.word}</strong>
                                <small className='chd-relation'>{item.relation === 'derived' ? '派生' : '原词'}</small>
                                <span className='chd-related-pos'>{partOfSpeechLabel(item.partOfSpeech)}</span>
                                <span className='chd-related-meaning'>{item.definition}</span>
                            </div>
                        ))}
                </section>
            ),
        context: view.target.context && (
            <section className='chd-context'>
                <h2>{view.target.contextIncomplete ? '当前可见语境' : '当前语境'}</h2>
                <p>{view.target.context}</p>
                {contextTranslation && !formulaMissing && <p className='chd-translation'>{contextTranslation}</p>}
                {formulaMissing && <p className='chd-notice'>译文未保留原式标记，请对照原图或切换服务重译。</p>}
                {view.target.sourceImage &&
                    (hasEvidence ? (
                        <figure className='chd-evidence'>
                            <figcaption>原文与公式对照 · 标记处以原图为准</figcaption>
                            <img
                                src={view.target.sourceImage}
                                alt='当前可见句子及公式原图'
                                onLoad={() => setLayoutVersion((v) => v + 1)}
                            />
                        </figure>
                    ) : (
                        <details onToggle={() => setLayoutVersion((v) => v + 1)}>
                            <summary>查看原文截图</summary>
                            <img
                                className='chd-original'
                                src={view.target.sourceImage}
                                alt='当前可见原文'
                                onLoad={() => setLayoutVersion((v) => v + 1)}
                            />
                        </details>
                    ))}
                {view.target.contextIncomplete && (
                    <small className='chd-muted'>仅翻译当前可见片段，不补写屏幕外内容</small>
                )}
            </section>
        ),
        collocations: collocations.length > 0 && (
            <section className='chd-section'>
                <h2>常见搭配</h2>
                {collocations.map((item, index) => (
                    <p key={index}>
                        <strong>{item.text}</strong>
                        <span className='chd-muted'>
                            {' '}
                            · {typeof item.translation === 'string' ? item.translation : ''}
                        </span>
                    </p>
                ))}
            </section>
        ),
        examples: examples.length > 0 && (
            <section className='chd-section'>
                <h2>例句</h2>
                {examples.map((item, index) => (
                    <div
                        className='chd-example'
                        key={index}
                    >
                        <p>{item.text}</p>
                        <p className='chd-muted'>{typeof item.translation === 'string' ? item.translation : ''}</p>
                    </div>
                ))}
            </section>
        ),
    };
    return (
        <article
            className='chd-card'
            ref={card}
            aria-label='悬浮词典'
        >
            <header
                onPointerDown={startDrag}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
            >
                <div>
                    <h1>{view.target.word}</h1>
                    <div className='chd-phonetic'>
                        {(Array.isArray(data?.phonetics) ? data.phonetics : []).join(' · ')}
                    </div>
                </div>
                <div className='chd-header-actions'>
                    <button
                        aria-label='发音'
                        title='发音'
                        onClick={() => action(() => speak(data || { word: view.target.word, sourceLanguage: 'auto' }))}
                    >
                        <FiVolume2 />
                    </button>
                    <button
                        aria-label='关闭'
                        title='关闭（Esc）'
                        onClick={() => invoke('hover_close')}
                    >
                        <FiX />
                    </button>
                </div>
            </header>
            <main>
                {view.loading && (
                    <div className='chd-loading'>
                        <span className='chd-dot' />
                        {view.contextStatus === 'reading'
                            ? '正在读取文中语境…'
                            : senses.length
                              ? '正在补全…'
                              : view.contextStatus === 'ready'
                                ? '正在查询文中释义…'
                                : '正在查询释义…'}
                    </div>
                )}
                {presentation
                    .filter((section) => section.visible)
                    .map((section) => (
                        <React.Fragment key={section.id}>{renderSections[section.id]}</React.Fragment>
                    ))}
                {view.failures?.length > 0 && (
                    <details className='chd-muted'>
                        <summary>已切换备用服务</summary>
                        {view.failures.map((item) => (
                            <p key={item}>{item}</p>
                        ))}
                    </details>
                )}
                {view.error && (
                    <p
                        className='chd-error'
                        role='alert'
                    >
                        {view.error}
                    </p>
                )}
            </main>
            <footer>
                <div className='chd-tools'>
                    <button
                        className='chd-save'
                        disabled={!senses.length || view.loading}
                        onClick={() =>
                            action(async () => {
                                await saveWord({
                                    ...data,
                                    sourceImage: view.target.sourceImage,
                                    formulas: view.target.formulas,
                                });
                                setNotice('已加入生词本');
                            })
                        }
                    >
                        <FiBookmark /> 加入生词本
                    </button>
                    <button
                        aria-label='复制'
                        title='复制'
                        disabled={!senses.length}
                        onClick={() =>
                            action(async () => {
                                await copy();
                                setNotice('已复制');
                            })
                        }
                    >
                        <FiCopy />
                    </button>
                    <button
                        aria-label='重译'
                        title='重译'
                        onClick={() => retry(view.provider)}
                    >
                        <FiRefreshCw />
                    </button>
                </div>
                <div className='chd-source'>
                    <select
                        aria-label='翻译服务'
                        value={view.provider}
                        onChange={(event) => retry(event.target.value)}
                    >
                        {providers.map((provider) => (
                            <option
                                key={provider}
                                value={provider}
                            >
                                {provider}
                            </option>
                        ))}
                    </select>
                    <span>{data?.cached ? '本地缓存' : view.loading ? '查询中' : 'Ctrlword'}</span>
                </div>
                {notice && (
                    <div
                        className='chd-notice'
                        role='status'
                    >
                        {notice}
                    </div>
                )}
                {data?.cacheWarning && <div className='chd-notice'>{data.cacheWarning}</div>}
            </footer>
        </article>
    );
}
