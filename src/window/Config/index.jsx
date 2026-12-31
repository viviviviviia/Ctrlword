import React, { useEffect } from 'react';
import { useLocation, useNavigate, useRoutes } from 'react-router-dom';
import { appWindow } from '@tauri-apps/api/window';
import WindowControl from '../../components/WindowControl';
import CtrlwordIcon from '../../components/CtrlwordIcon';
import SideBar from './components/SideBar';
import { osType } from '../../utils/env';
import routes from './routes';
import './style.css';
const settingsPages = [
    ['/settings', '取词与翻译'],
    ['/service', '翻译服务'],
    ['/general', '通用'],
    ['/hotkey', '快捷键'],
    ['/recognize', '截图识别'],
    ['/translate', '翻译窗口'],
    ['/backup', '备份'],
    ['/about', '关于'],
];
export default function Config() {
    const { pathname } = useLocation(),
        navigate = useNavigate(),
        page = useRoutes(routes);
    const primary = { '/vocabulary': '生词本', '/review': '复习', '/queries': '查询记录' };
    const inSettings = !primary[pathname] && pathname !== '/history';
    useEffect(() => {
        if (appWindow.label === 'config') appWindow.show();
    }, []);
    return (
        <div className='cw-shell'>
            <aside className='cw-sidebar'>
                <div
                    className='cw-drag-space'
                    data-tauri-drag-region='true'
                />
                <div className='cw-brand'>
                    <CtrlwordIcon size={37} />
                    <div>
                        <strong>Ctrlword</strong>
                        <small>阅读 · 理解 · 记住</small>
                    </div>
                </div>
                <SideBar />
            </aside>
            <div className='cw-workspace'>
                <div className='cw-titlebar'>
                    <div data-tauri-drag-region='true'>
                        {primary[pathname] || (pathname === '/history' ? '原翻译记录' : '设置')}
                    </div>
                    {osType !== 'Darwin' && <WindowControl />}
                </div>
                {inSettings && (
                    <nav
                        className='cw-settings-nav'
                        aria-label='设置分类'
                    >
                        {settingsPages.map(([path, label]) => (
                            <button
                                key={path}
                                aria-current={
                                    pathname === path || (path === '/settings' && pathname === '/hover')
                                        ? 'page'
                                        : undefined
                                }
                                onClick={() => navigate(path)}
                            >
                                {label}
                            </button>
                        ))}
                    </nav>
                )}
                <main className='cw-page'>{page}</main>
            </div>
        </div>
    );
}
