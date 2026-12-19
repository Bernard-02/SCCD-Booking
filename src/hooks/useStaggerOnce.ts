/**
 * 清單進場：第一次出現時一列一列浮上來（css/animations.css 的 .stagger），之後不再播。
 * 同一個 key 這次開站只播一次——元件卸載再掛上（設備頁清單／現況切換）、換分類、重抓資料都不重播；重新整理才會再播。
 *
 * 用法：每一列要是清單容器的直接子元素
 *   const [staggerCls, staggerEvents] = useStaggerOnce('equipment-list')
 *   <div className={`overflow-y-auto ${staggerCls}`} {...staggerEvents}>{rows}</div>
 * 清單被 display:none 藏著（hidden）不用管，顯示出來才開始播；被 invisible 藏著（列已經畫好、等資料）時動畫照樣在跑，
 * 要傳 ready＝看得到了沒，不然看到時已經播完（例：空間頁教室等佔用查完才顯示）
 */
import { useState, type AnimationEvent } from 'react'

const played = new Set<string>()

export function useStaggerOnce(key: string, ready = true) {
  const [on, setOn] = useState(() => !played.has(key))
  const events = on ? {
    // 真的開始播才記（資料還沒到、清單還沒畫出來時不算；StrictMode 會把 useState 的初值跑兩次，不能在那裡記）
    onAnimationStart: () => { played.add(key) },
    // 最後一列播完才拿掉 class（前面的列先播完，提早拿掉後面的會跳到終點）；拿掉後新掛上的列（換分類）直接出現
    onAnimationEnd: (e: AnimationEvent<HTMLElement>) => { if (e.target === e.currentTarget.lastElementChild) setOn(false) },
  } : {}
  return [on && ready ? 'stagger' : '', events] as const
}
