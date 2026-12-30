/**
 * 手機從下往上滑出的面板（日期列與它的日曆，2026-11-30）：
 * 最上面一條把手，沒有 X——點把手、把手往下拉超過 80px、點面板外面、Esc 都會收起，沒拉夠彈回去。
 * 一直掛著，收起來時滑到畫面外並 invisible（Tab 進不去），開關才都有滑動；所以關掉時內容要留著（呼叫端別清掉），滑下去的過程才不會先消失。
 * 層級在 Header（1000）之上、Toast（2000）之下：面板裡操作的提示才看得到。
 * children 自己排版（面板是 flex 直排：捲動的那塊 flex-1 min-h-0 overflow-y-auto，底部按鈕 flex-shrink-0）；className 給高度。
 */

import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../stores/langStore'
import { useEscClose } from '../../hooks/useEscClose'

/** 面板頂端的把手：點一下、往下拉超過 80px＝收起。ConfirmDialog 的 sheet 也用這個；dragStyle 掛在面板上 */
export const useSheetHandle = (onClose: () => void, className = '') => {
  const t = useT()
  // dragY＝目前被往下拉了幾 px
  // ponytail: 只有把手那一條能拖；要整個面板都能往下拉，得另外判斷內容是不是已經捲到頂
  const [dragY, setDragY] = useState(0)
  const drag = useRef({ y: 0, active: false, moved: false })
  const grab = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      drag.current = { y: e.clientY, active: true, moved: false }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!drag.current.active) return
      const dy = Math.max(0, e.clientY - drag.current.y)
      if (dy > 4) drag.current.moved = true
      setDragY(dy)
    },
    onPointerUp: () => {
      drag.current.active = false
      if (dragY > 80) onClose()
      setDragY(0)
    },
    onPointerCancel: () => { drag.current.active = false; setDragY(0) },
    // 點一下（或鍵盤 Enter）＝收起；拖過的那一下不算
    onClick: () => { if (!drag.current.moved) onClose(); drag.current.moved = false }
  }

  return {
    dragStyle: dragY ? { translate: `0 ${dragY}px`, transition: 'none' } : undefined,
    // touch-none：手指在這條上拖不會變成捲頁面
    handle: (
      <button type="button" aria-label={t('Close', '關閉')} className={`flex-shrink-0 flex justify-center py-3 cursor-grab touch-none ${className}`} {...grab}>
        <span className="w-10 h-1 rounded-full bg-gray-mid" />
      </button>
    )
  }
}

interface Props {
  open: boolean
  onClose: () => void
  label: string // 給螢幕閱讀器的面板名稱
  className?: string // 高度：預設依內容、最高到離頂部 3rem
  children: React.ReactNode
}

const BottomSheet: React.FC<Props> = ({ open, onClose, label, className = 'max-h-[calc(100dvh-3rem)]', children }) => {
  const sheetRef = useRef<HTMLDivElement>(null)
  const { dragStyle, handle } = useSheetHandle(onClose)

  // 開著時 Esc 關閉、焦點移進面板
  useEscClose(open, onClose)
  useEffect(() => { if (open) sheetRef.current?.focus() }, [open])

  return createPortal(
    // visibility 只有收起時過場（等滑下去）；打開時馬上 visible，不然上面的 focus 沒作用
    <div className={`fixed inset-0 z-[1500] flex items-end justify-center ${open ? '' : 'invisible transition-[visibility] duration-300'}`}>
      <div className={`absolute inset-0 bg-black/80 transition-opacity duration-300 ${open ? '' : 'opacity-0'}`} onClick={onClose} />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        style={dragStyle}
        className={`relative w-full max-w-lg ${className} flex flex-col bg-gray-darker rounded-t-2xl outline-none transition-transform duration-300 ease-out motion-reduce:transition-none ${open ? '' : 'translate-y-full'}`}
      >
        {handle}
        {children}
      </div>
    </div>,
    document.body
  )
}

export default BottomSheet
