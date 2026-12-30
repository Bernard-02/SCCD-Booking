/**
 * Toast 通知組件
 * 樣式在 css/common.css 的 .toast（桌機 Header 下面、跟返回箭頭那一行置中、從右側滑入；手機底部分頁列上方、從下面浮上來）
 */

import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { BTN, TAP } from './btn'

/**
 * 開頭／結尾的全形標點只有半邊有字，另外半邊是空白：「已刪除「…」」右邊看起來多空 7px、字偏左（2026-12-18 量過）。
 * 只把頭尾那一個字換成半形寬（字型的 halt），句子中間的標點照舊全形，不然讀起來太擠
 */
const OPEN_PUNCT = '「『（〔【《〈'
const CLOSE_PUNCT = '」』）〕】》〉。，、；：！？'
const halt = (ch: string) => <span style={{ fontFeatureSettings: '"halt"' }}>{ch}</span>
export const trimPunct = (text: string): React.ReactNode => {
  const head = text && OPEN_PUNCT.includes(text[0]) ? text[0] : ''
  const rest = text.slice(head.length)
  const tail = rest && CLOSE_PUNCT.includes(rest[rest.length - 1]) ? rest[rest.length - 1] : ''
  if (!head && !tail) return text
  return <>{head && halt(head)}{rest.slice(0, rest.length - tail.length)}{tail && halt(tail)}</>
}

interface ToastProps {
  message: string
  onClose: () => void
  duration?: number
  type?: 'success' | 'error'
  /** 可復原的操作（刪除後）：訊息右邊多一顆復原鈕，樣式同清單頁刪除品項的那顆；label＝讀屏／tooltip 文字 */
  undo?: { label: string; run: () => void }
}

const Toast: React.FC<ToastProps> = ({ message, onClose, duration = 3000, type = 'success', undo }) => {
  const [show, setShow] = useState(false)

  useEffect(() => {
    // 延遲顯示動畫
    setTimeout(() => setShow(true), 10)

    // 自動關閉
    const timer = setTimeout(() => {
      setShow(false)
      setTimeout(onClose, 400) // 等待動畫完成後才調用 onClose
    }, duration)

    return () => clearTimeout(timer)
  }, [onClose, duration])

  // 樣式全部交給 css/common.css 的 .toast 系列（含 show/error 狀態與手機版），這裡只切 class。
  // role：讀屏會唸出來（錯誤用 alert 立刻插話，其餘 status 等目前的話唸完）
  // 掛在 body：手機明細頁（DetailPage）開著時整頁會位移，留在頁面裡會跟著移、被明細蓋住
  return createPortal(
    <div role={type === 'error' ? 'alert' : 'status'} className={`toast ${show ? 'show' : ''} ${type === 'error' ? 'error' : ''} ${undo ? 'flex items-center gap-4' : ''}`}>
      <p>{trimPunct(message)}</p>
      {undo && (
        <button
          type="button"
          onClick={() => { undo.run(); onClose() }}
          aria-label={undo.label}
          title={undo.label}
          className={`flex items-center text-black ${TAP} ${BTN}`}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>undo</span>
        </button>
      )}
    </div>,
    document.body
  )
}

export default Toast
