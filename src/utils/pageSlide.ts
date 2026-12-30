/**
 * 手機的推頁動畫（通知頁，2026-11-20）：新的一頁整頁從右邊蓋上來，返回時往右退出去，底下是前一頁的畫面。
 * 用瀏覽器原生的 View Transitions（Chrome 111／Safari 18 起；沒有的直接換頁、沒有動畫），動畫本身在 css/animations.css。
 * 換頁不是同步的（React Router 包在 startTransition 裡、頁面又是 lazy），所以等新頁的 Header 掛上來（pageReady）才讓瀏覽器拍新畫面。
 */

import { flushSync } from 'react-dom'

/**
 * 同一頁裡整塊換內容時淡入淡出（清單／現況切換，2026-12-18 Bernard：直接換太硬）：View Transitions 的預設交叉淡化（0.25 秒）。
 * 只有內容那塊（加 class `view-fade` 的那層）淡入淡出，其餘（切換鈕本身、左欄）直接換（同日 Bernard：按鈕不用跟著淡）——
 * 轉場期間 html 掛 data-fade，CSS 只在這時候給 .view-fade 一個 view-transition-name、把整頁那層的動畫關掉（css/animations.css）。
 * 名字只在轉場期間才有：平常就掛著的話，手機推頁（slidePage）時內容會變成獨立一層、不跟著整頁滑。
 * 用法：crossfade(() => setView(v))。沒有這個 API、系統設定減少動態時直接換。
 * update 要用 flushSync 同步畫完，瀏覽器才拍得到新畫面；新畫面是活的，淡入途中資料到了照樣會出現
 */
export const crossfade = (update: () => void) => {
  const root = document.documentElement
  if (!document.startViewTransition || root.dataset.slide || matchMedia('(prefers-reduced-motion: reduce)').matches) return update()
  root.dataset.fade = ''
  const vt = document.startViewTransition(() => flushSync(update))
  const done = () => { delete root.dataset.fade }
  vt.finished.then(done, done)
}

let ready: (() => void) | undefined

/** 新的一頁畫出來了（Header 換頁時呼叫） */
export const pageReady = () => {
  ready?.()
  ready = undefined
}

/** cover＝推進來的是蓋滿全螢幕的明細頁（從清單點品項）：底部分頁列跟著整頁一起推，不自己留在原位 */
export const slidePage = (dir: 'push' | 'pop', go: () => void, cover = false) => {
  if (!document.startViewTransition) return go()
  const root = document.documentElement
  if (root.dataset.slide) return // 上一次還在播（連點）
  root.dataset.slide = dir
  root.toggleAttribute('data-cover', cover)
  const vt = document.startViewTransition(() => new Promise<void>(resolve => {
    // 等新頁的這段時間畫面是凍住的：1 秒還沒好（網路慢、頁面還沒載完）就不播動畫、直接換
    const giveUp = setTimeout(() => { vt.skipTransition(); resolve() }, 1000)
    ready = () => { clearTimeout(giveUp); resolve() }
    go()
  }))
  const done = () => { delete root.dataset.slide; root.removeAttribute('data-cover') }
  vt.finished.then(done, done)
}
