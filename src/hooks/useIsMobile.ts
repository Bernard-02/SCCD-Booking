/**
 * 手機寬度判斷（CLAUDE.md RWD 標準：md 768px 為分界）。
 * 排列差異用 CSS（max-md:）就好，只有「渲染內容不同」才用這個，例如 Calendar 單月／雙月。
 */

import { useSyncExternalStore } from 'react'

/** 目前符不符合這個 media query（視窗變了會重畫）。其他斷點用這個，例如日期列 lg 以下：useMedia('(width < 64rem)') */
export const useMedia = (query: string) => useSyncExternalStore(
  onChange => {
    const mq = window.matchMedia(query)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  },
  () => window.matchMedia(query).matches
)

export const useIsMobile = () => useMedia('(max-width: 767px)')
