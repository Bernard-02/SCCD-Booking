/**
 * 彈窗關掉時播反向動畫（2026-11-29 Bernard）：開＝背景淡入、框從 95% 放大，關＝反過來。
 * 彈窗關掉時元件就卸載了（isOpen=false 回 null，或父層 {x && <Dialog/>} 直接拿掉），React 沒辦法多留它 0.2 秒，
 * 所以卸載的那一刻把背景那層 DOM 複製一份放回 body 播完再移除——畫面就是最後看到的樣子，呼叫端不用改。
 * 複製出來的沒有事件、inert，點不到也按不到。動畫在 css/animations.css 的 .dialog-*。
 * 用法：背景那層 ref={useDialogExit()}＋class dialog-backdrop，框加 class dialog-box。
 */

import { useCallback, useRef } from 'react'

const MS = 200 // ＝css/animations.css 的 .dialog-closing

export function useDialogExit() {
  const node = useRef<HTMLElement | null>(null)
  return useCallback((el: HTMLElement | null) => {
    if (el) { node.current = el; return }
    const last = node.current
    node.current = null
    if (!last) return
    const ghost = last.cloneNode(true) as HTMLElement
    ghost.classList.add('dialog-closing')
    ghost.setAttribute('inert', '')
    document.body.appendChild(ghost)
    setTimeout(() => ghost.remove(), MS)
  }, [])
}
