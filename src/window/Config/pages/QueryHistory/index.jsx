import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input } from '@nextui-org/react';
import { listQueries, saveWord } from '../../../../hover/storage';
import { friendlyError } from '../../../../hover/settings';
export default function QueryHistory() {
    const [items, setItems] = useState([]),
        [search, setSearch] = useState(''),
        [message, setMessage] = useState('');
    const navigate = useNavigate();
    useEffect(() => {
        let active = true;
        const timer = setTimeout(
            () =>
                listQueries(search)
                    .then((v) => active && setItems(v))
                    .catch((e) => active && setMessage(friendlyError(e))),
            150
        );
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [search]);
    return (
        <div className='p-4 flex flex-col gap-4'>
            <header className='flex justify-between items-center'>
                <div>
                    <h1 className='text-2xl font-semibold'>查询记录</h1>
                    <p className='text-sm text-default-500 mt-2'>回到读过的词与语境</p>
                </div>
                <Button
                    variant='light'
                    onPress={() => navigate('/history')}
                >
                    原翻译记录
                </Button>
            </header>
            <Input
                aria-label='搜索查询记录'
                placeholder='搜索单词或语境'
                value={search}
                onValueChange={setSearch}
            />
            {message && (
                <p
                    role='status'
                    className='text-sm'
                >
                    {message}
                </p>
            )}
            {!items.length && <div className='cw-empty'>暂无匹配的查询记录。轻按左 Ctrl 开始查词。</div>}
            {items.map((item) => {
                let data = {};
                try {
                    data = JSON.parse(item.result_json);
                } catch {}
                return (
                    <details
                        className='cw-word-row'
                        key={item.id}
                    >
                        <summary>
                            <strong>{item.word}</strong>
                            <span>{data.senses?.[0]?.definition}</span>
                            <small>{new Date(item.queried_at).toLocaleDateString()}</small>
                        </summary>
                        <div className='cw-word-detail'>
                            <p>{item.context}</p>
                            <p className='text-default-500 mt-2'>{data.contextTranslation}</p>
                            {data.formulas?.length > 0 && (
                                <p className='text-xs text-default-500 mt-2'>
                                    原式截图仅在本次查询中展示，收藏时可随词条保存；历史记录不自动保存截图。
                                </p>
                            )}
                            <div className='flex justify-between mt-4'>
                                <small>
                                    {data.provider} · {new Date(item.queried_at).toLocaleString()}
                                </small>
                                <Button
                                    size='sm'
                                    variant='flat'
                                    onPress={() =>
                                        saveWord(data)
                                            .then(() => setMessage('已加入生词本'))
                                            .catch((e) => setMessage(friendlyError(e)))
                                    }
                                >
                                    加入生词本
                                </Button>
                            </div>
                        </div>
                    </details>
                );
            })}
        </div>
    );
}
