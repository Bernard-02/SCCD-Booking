/**
 * ConfirmDialog 組件
 * 可重用的確認對話框，用於需要用戶二次確認的重要操作；
 * children 可塞輸入欄位（例：忘記密碼），hideCancel 用於只需「確認」的告知訊息，
 * closeOnly＝純資訊視窗（不顯示確認／取消列；右上 X 所有彈窗一律有，2026-11-01 統一）
 * 按 Enter＝確認（hooks/useEnterConfirm，2026-11-14），variant='danger' 除外。
 */

import { BTN } from '@/components/common/btn'
import React from 'react'
import { useDialogExit } from '@/hooks/useDialogExit'
import { useEscClose } from '@/hooks/useEscClose'
import CloseButton from './CloseButton'
import { createPortal } from 'react-dom'
import { useT } from '../../stores/langStore'
import { useEnterConfirm } from '../../hooks/useEnterConfirm'

interface ConfirmDialogProps {
  isOpen: boolean
  title: string
  titleEn?: string
  message?: string // 只用 children 呈現內容時可省略
  messageEn?: string
  confirmText?: string
  confirmTextZh?: string
  cancelText?: string
  cancelTextZh?: string
  onConfirm?: () => void // closeOnly 時不需要
  onCancel: () => void
  variant?: 'default' | 'danger'
  children?: React.ReactNode // 訊息下方的自訂內容
  confirmDisabled?: boolean
  hideCancel?: boolean
  closeOnly?: boolean
  solidConfirm?: boolean // 確認鈕實心白底（清單頁送出前的確認，2026-11-30）；其餘照舊只有字
  wide?: boolean         // 寬一點（max-w-2xl）：內容是品項清單時
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  titleEn,
  message,
  messageEn,
  confirmText = 'Confirm',
  confirmTextZh = '確認',
  cancelText = 'Cancel',
  cancelTextZh = '取消',
  onConfirm,
  onCancel,
  variant = 'default',
  children,
  confirmDisabled = false,
  hideCancel = false,
  closeOnly = false,
  solidConfirm = false,
  wide = false
}) => {
  const t = useT()
  // Enter＝確認；危險動作（刪除、取消訂單）要用點的。危險／純資訊的視窗也要佔住最上層（只是不做事）：
  // 疊在表單對話框上面時（例：修改組合裡按刪除），Enter 才不會被底下那個表單收走、直接存檔
  useEnterConfirm(isOpen, closeOnly || variant === 'danger' ? undefined : onConfirm, !confirmDisabled)
  useEscClose(isOpen, onCancel, true) // Esc 關閉＋鎖背景捲動

  const exitRef = useDialogExit() // 關掉時播反向動畫

  if (!isOpen) return null

  // 根據 variant 設置確認按鈕文字顏色
  const getConfirmButtonTextColor = () =>
    variant === 'danger' ? 'text-error' : 'text-white'

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
      onClick={onCancel}
    >
      {/* 對話框容器 */}
      <div
        className={`dialog-box relative bg-gray-darker border-[1.5px] border-gray-mid ${wide ? 'max-w-2xl' : 'max-w-lg'} w-full mx-4 flex flex-col rounded-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 右上 X＝取消（2026-11-01 起所有彈窗統一） */}
        <CloseButton onClick={onCancel} label={t('Close', '關閉')} className="absolute top-6 right-6" />

        {/* 標題區 */}
        <div className="px-6 pt-6 pr-14">
          <h2 className="text-sm text-white font-normal">{t(titleEn ?? title, title)}</h2>
        </div>

        {/* 內容區 */}
        <div className={`px-6 ${closeOnly ? 'pt-4 pb-6' : 'py-4'}`}>
          {message && (
            <p className="text-xs text-gray-light leading-relaxed whitespace-pre-line">
              {t(messageEn ?? message, message)}
            </p>
          )}
          {children}
        </div>

        {!closeOnly && (<>
        {/* 橫線 */}
        <div className="px-6">
          <div className="border-t border-gray-mid"></div>
        </div>

        {/* 按鈕區 */}
        <div className="px-6 py-4 flex justify-end items-center gap-6">
          {/* 取消按鈕 */}
          {!hideCancel && (
            <button
              onClick={onCancel}
              className={`text-gray-light ${BTN}`}
            >
              <span className="text-xs">{t(cancelText, cancelTextZh)}</span>
            </button>
          )}

          {/* 確認按鈕 */}
          <button
            onClick={onConfirm}
            disabled={confirmDisabled}
            className={`${solidConfirm ? 'h-9 px-4 rounded-lg bg-white text-black' : getConfirmButtonTextColor()} ${BTN}`}
          >
            <span className="text-xs">{t(confirmText, confirmTextZh)}</span>
          </button>
        </div>
        </>)}
      </div>
    </div>,
    document.body
  )
}

export default ConfirmDialog
