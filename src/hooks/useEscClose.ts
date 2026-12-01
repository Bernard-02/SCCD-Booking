/**
 * 對話框開著時按 Esc＝關閉；lockScroll＝順便鎖住背景捲動（前台的彈窗）。
 * 原本各對話框各寫一份 keydown＋body.style.overflow，2026-11-30 收成這支。
 */

import { useEffect, useRef } from 'react'

export function useEscClose(open: boolean, onClose: () => void, lockScroll = false) {
  const latest = useRef(onClose)
  latest.current = onClose

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') latest.current() }
    window.addEventListener('keydown', onKey)
    if (lockScroll) document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      if (lockScroll) document.body.style.overflow = ''
    }
  }, [open, lockScroll])
}
