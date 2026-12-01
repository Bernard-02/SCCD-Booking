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
    <div ref={exitRef} className="dialog-backdrop fixed inset-0 bg-black/80 z-[9999] flex items-center justify-center py-20" onClick={onClose}>
      <CloseButton onClick={onClose} label={t('Close', '關閉')} className="absolute top-20 right-8 z-10" />
      <img src={src} alt={alt} className="dialog-box max-w-full max-h-full object-contain" onClick={e => e.stopPropagation()} />
    </div>,
    document.body
  )
}

export default ImageLightbox
