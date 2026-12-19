/**
 * 彈窗關掉時播反向動畫（2026-11-29 Bernard）：開＝背景淡入、框從 95% 放大，關＝反過來。
 * 彈窗關掉時元件就卸載了（isOpen=false 回 null，或父層 {x && <Dialog/>} 直接拿掉），React 沒辦法多留它 0.2 秒，
 * 所以卸載的那一刻把那層 DOM 複製一份放回原位（同一個父層、同一個位置）播完再移除——畫面就是最後看到的樣子，呼叫端不用改。
 * 複製出來的沒有事件、inert，點不到也按不到。動畫在 css/animations.css 的 .dialog-*／.pop-*。
 * 用法：彈窗＝背景那層 ref={useDialogExit()}＋class dialog-backdrop，框加 class dialog-box；
 * 下拉／彈出選單（2026-12-15 Bernard：收起也要縮回去）＝清單那層 ref={usePopExit()}＋class pop-in。
 * 放回原位而不是 body：沒 portal、用 absolute 定位的選單（Footer 連結、已選日期）放到 body 會跑位。
 */

import { useCallback, useRef } from 'react'

function useExit(closing: string, ms: number) {
  const node = useRef<HTMLElement | null>(null)
  return useCallback((el: HTMLElement | null) => {
    if (el) { node.current = el; return }
    const last = node.current
    node.current = null
    if (!last) return
    const ghost = last.cloneNode(true) as HTMLElement
    ghost.classList.add(closing)
    ghost.setAttribute('inert', '')
    // ref 收到 null 時 React 還沒把它拿掉，接在它後面；萬一已經拿掉了就放 body
    if (last.parentNode) last.parentNode.insertBefore(ghost, last.nextSibling)
    else document.body.appendChild(ghost)
    setTimeout(() => ghost.remove(), ms)
  }, [closing, ms])
}

/** 時間要跟 css/animations.css 的 .dialog-closing 一樣 */
export const useDialogExit = () => useExit('dialog-closing', 200)
/** 時間要跟 css/animations.css 的 .pop-closing 一樣 */
export const usePopExit = () => useExit('pop-closing', 150)
