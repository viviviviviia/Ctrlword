import React from 'react';
export default function CtrlwordIcon({ size = 32 }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox='0 0 64 64'
            aria-hidden='true'
        >
            <rect
                width='64'
                height='64'
                rx='16'
                fill='currentColor'
            />
            <path
                d='M43 21H25a9 9 0 0 0-9 9v8a9 9 0 0 0 9 9h18v-7H25a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h18zM45 12h10v10h-5v-5h-5z'
                fill='var(--cw-bg, white)'
            />
        </svg>
    );
}
