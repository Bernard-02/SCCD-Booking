/**
 * ConfirmDialog 組件
 * 可重用的確認對話框，用於需要用戶二次確認的重要操作；
 * children 可塞輸入欄位（例：忘記密碼），
 * closeOnly＝純資訊視窗（不顯示確認／取消列；右上 X 所有彈窗一律有，2026-11-01 統一）
 * 按 Enter＝確認（hooks/useEnterConfirm，2026-11-14），variant='danger' 除外。
 */

import { BTN, BTN_INVERT, DIALOG_CTA } from '@/components/common/btn'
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
  closeOnly?: boolean
  wide?: boolean         // 寬一點（max-w-2xl）：內容是品項清單時
  // 確認鈕左邊的第二個動作（灰底鈕；例：要整組借嗎？的「單件加入」）
  secondaryText?: string
  secondaryTextZh?: string
  onSecondary?: () => void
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
  closeOnly = false,
  wide = false,
  secondaryText,
  secondaryTextZh,
  onSecondary
}) => {
  const t = useT()
  // Enter＝確認；危險動作（刪除、取消訂單）要用點的。危險／純資訊的視窗也要佔住最上層（只是不做事）：
  // 疊在表單對話框上面時（例：修改組合裡按刪除），Enter 才不會被底下那個表單收走、直接存檔
  useEnterConfirm(isOpen, closeOnly || variant === 'danger' ? undefined : onConfirm, !confirmDisabled)
  useEscClose(isOpen, onCancel, true) // Esc 關閉＋鎖背景捲動

  const exitRef = useDialogExit() // 關掉時播反向動畫

  if (!isOpen) return null

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
      onClick={onCancel}
    >
      {/* 對話框容器 */}
      <div
        className={`dialog-box relative bg-gray-darker border-[1.5px] border-gray-mid ${wide ? 'max-w-2xl' : 'max-w-lg'} w-full mx-4 max-h-[calc(100dvh-2rem)] flex flex-col rounded-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 右上 X＝取消（2026-11-01 起所有彈窗統一） */}
        <CloseButton onClick={onCancel} label={t('Close', '關閉')} className="absolute top-6 right-6" />

        {/* 標題區 */}
        <div className="px-6 pt-6 pr-14">
          <h2 className="text-sm text-white font-normal">{t(titleEn ?? title, title)}</h2>
        </div>

        {/* 內容區：只有一段文字時上下都 16（2026-12-07 Bernard：寫一樣的數字，不為了行高留白補成 18）；下面接的是清單、選項這類框時下距 24。
            比視窗高時只有這塊捲，標題與按鈕不動（2026-12-08 Bernard：組合零件很多時）；x 要寫 hidden，不然撐大點擊範圍的 after 會讓整塊左右晃。
            不畫捲軸（捲軸只給文字，2026-12-18 Bernard：捲軸 4px 會讓卡片右緣對不齊按鈕）。
            下距寫在捲動區外面（按鈕列的 pt）：捲動時內容被切在這塊的下緣，跟按鈕之間照樣隔 16／24（2026-12-18 Bernard：原本貼著按鈕） */}
        <div className="px-6 pt-4 min-h-0 overflow-y-auto overflow-x-hidden">
          {message && (
            <p className="text-xs text-gray-light leading-relaxed whitespace-pre-line">
              {t(messageEn ?? message, message)}
            </p>
          )}
          {children}
        </div>

        {/* 按鈕區：沒有橫線、確認是實心鈕（btn.ts 的 DIALOG_CTA）；沒有按鈕（closeOnly）時只留內容的下距 */}
        {closeOnly ? <div className={children ? 'pt-6' : 'pt-4'} /> : (
        <div className={`px-6 ${children ? 'pt-6' : 'pt-4'} pb-6 flex justify-end items-center gap-6`}>
          {/* 取消按鈕 */}
          <button
            onClick={onCancel}
            className={`text-gray-light ${BTN}`}
          >
            <span className="text-xs">{t(cancelText, cancelTextZh)}</span>
          </button>

          {/* 第二個動作＋確認按鈕：兩顆實心鈕之間 12px */}
          <div className="flex gap-3">
            {onSecondary && (
              <button onClick={onSecondary} className={`${DIALOG_CTA} bg-gray-dark !text-white ${BTN_INVERT} enabled:hover:!text-black`}>
                <span className="text-xs">{t(secondaryText ?? '', secondaryTextZh ?? '')}</span>
              </button>
            )}
            <button
              onClick={onConfirm}
              disabled={confirmDisabled}
              className={`${DIALOG_CTA} ${variant === 'danger' ? 'bg-error' : 'bg-white'} ${BTN}`}
            >
              <span className="text-xs">{t(confirmText, confirmTextZh)}</span>
            </button>
          </div>
        </div>
        )}
      </div>
    </div>,
    document.body
  )
}

export default ConfirmDialog
