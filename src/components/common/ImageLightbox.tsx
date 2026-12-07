/**
 * 點圖放大的全螢幕圖（清單、設備、教室共用；2026-12-01 從三份一樣的收成這支）。
 * 點背景、X、Esc 關閉；開關動畫同其他彈窗。呼叫端 {src && <ImageLightbox …/>}，直接拿掉也有關的動畫（useDialogExit）。
 */

import React from 'react'
import { createPortal } from 'react-dom'
import CloseButton from './CloseButton'
import { useDialogExit } from '../../hooks/useDialogExit'
import { useEscClose } from '../../hooks/useEscClose'
import { useT } from '../../stores/langStore'

const ImageLightbox: React.FC<{ src: string; alt: string; onClose: () => void }> = ({ src, alt, onClose }) => {
  const t = useT()
  const exitRef = useDialogExit()
  useEscClose(true, onClose, true) // Esc 關閉＋鎖背景捲動

  return createPortal(
    <div ref={exitRef} className="dialog-backdrop fixed inset-0 bg-black/80 z-[9999] flex items-center justify-center" onClick={onClose}>
      {/* 桌機（md 以上）X 固定在同一個位置、不跟著圖片大小跑（2026-12-07 Bernard）：右緣對齊 --gutter（同 Header 的 icon），
          高度＝頁面第一行（返回箭頭那行，同 Toast），不疊在 Header 上；圖片左右各再讓出 X 的寬＋12px，窄的桌機也不會壓到 X */}
      <CloseButton onClick={onClose} label={t('Close', '關閉')} className="max-md:hidden absolute top-[calc(var(--gutter)+4rem)] right-[var(--gutter)]" />
      {/* 手機 X 在圖片右上角外面、跟著圖片走（2026-12-06 Bernard）：放螢幕右上角會疊在透出來的 Header icon 上。
          圖片左右留頁面邊距（--gutter）不貼螢幕邊，上下各留 80px 給 X；尺寸用視窗單位，外層才包得住圖、X 對得到圖的邊。
          最大 960×720（2026-12-06 Bernard）：寬圖被寬度卡住、高圖被高度卡住，大螢幕上不會撐滿 */}
      <div className="dialog-box relative" onClick={e => e.stopPropagation()}>
        <CloseButton onClick={onClose} label={t('Close', '關閉')} className="md:hidden absolute -top-9 right-0" />
        <img src={src} alt={alt} className="block max-w-[min(100vw-2*var(--gutter),960px)] md:max-w-[min(100vw-2*var(--gutter)-72px,960px)] max-h-[min(100dvh-160px,720px)] object-contain" />
      </div>
    </div>,
    document.body
  )
}

export default ImageLightbox
