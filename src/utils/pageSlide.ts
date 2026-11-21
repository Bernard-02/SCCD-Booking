/**
 * 手機的推頁動畫（通知頁，2026-11-20）：新的一頁整頁從右邊蓋上來，返回時往右退出去，底下是前一頁的畫面。
 * 用瀏覽器原生的 View Transitions（Chrome 111／Safari 18 起；沒有的直接換頁、沒有動畫），動畫本身在 css/animations.css。
 * 換頁不是同步的（React Router 包在 startTransition 裡、頁面又是 lazy），所以等新頁的 Header 掛上來（pageReady）才讓瀏覽器拍新畫面。
 */

let ready: (() => void) | undefined

/** 新的一頁畫出來了（Header 換頁時呼叫） */
export const pageReady = () => {
  ready?.()
  ready = undefined
}

export const slidePage = (dir: 'push' | 'pop', go: () => void) => {
  if (!document.startViewTransition) return go()
  const root = document.documentElement
  if (root.dataset.slide) return // 上一次還在播（連點）
  root.dataset.slide = dir
  const vt = document.startViewTransition(() => new Promise<void>(resolve => {
    // 等新頁的這段時間畫面是凍住的：1 秒還沒好（網路慢、頁面還沒載完）就不播動畫、直接換
    const giveUp = setTimeout(() => { vt.skipTransition(); resolve() }, 1000)
    ready = () => { clearTimeout(giveUp); resolve() }
    go()
  }))
  const done = () => { delete root.dataset.slide }
  vt.finished.then(done, done)
}
