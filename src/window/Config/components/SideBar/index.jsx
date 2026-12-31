import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FiBookOpen, FiRepeat, FiClock, FiSettings, FiSun, FiMoon } from 'react-icons/fi';
import { useConfig } from '../../../../hooks';
import { useTheme } from 'next-themes';
export default function SideBar() {
    const navigate = useNavigate(),
        { pathname } = useLocation();
    const [theme, setTheme] = useConfig('app_theme', 'system');
    const { resolvedTheme } = useTheme();
    const dark = (theme === 'system' ? resolvedTheme : theme) === 'dark';
    const sections = [
        ['/vocabulary', '生词本', FiBookOpen],
        ['/review', '复习', FiRepeat],
        ['/queries', '查询记录', FiClock],
        ['/settings', '设置', FiSettings],
    ];
    const selected =
        sections.slice(0, 3).find(([path]) => pathname === path)?.[0] ||
        (pathname === '/history' ? '/queries' : '/settings');
    return (
        <div className='cw-navigation'>
            <nav aria-label='主导航'>
                {sections.map(([path, label, Icon]) => (
                    <button
                        key={path}
                        className={selected === path ? 'active' : ''}
                        aria-current={selected === path ? 'page' : undefined}
                        onClick={() => navigate(path)}
                    >
                        <Icon size={20} />
                        <span>{label}</span>
                    </button>
                ))}
            </nav>
            <div className='cw-sidebar-bottom'>
                <div
                    className='cw-theme'
                    role='group'
                    aria-label='皮肤'
                >
                    <button
                        aria-pressed={!dark}
                        onClick={() => setTheme('light')}
                    >
                        <FiSun />
                        白天
                    </button>
                    <button
                        aria-pressed={dark}
                        onClick={() => setTheme('dark')}
                    >
                        <FiMoon />
                        暗夜
                    </button>
                </div>
                <p>轻按左 Ctrl · 即时查词</p>
            </div>
        </div>
    );
}
