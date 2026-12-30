/**
 * ConfirmDialog 組件
 * 可重用的確認對話框，用於需要用戶二次確認的重要操作；
 * children 可塞輸入欄位（例：忘記密碼），
 * closeOnly＝純資訊視窗（不顯示確認／取消列；右上 X 所有彈窗一律有，2026-11-01 統一）
 * sheet＝手機（md 以下）改成從底部滑上來的操作面板：把手、按鈕直排全寬、取消在最下面（2026-12-29 Bernard，要選東西的視窗用；單純確認的維持置中）
 * 按 Enter＝確認（hooks/useEnterConfirm，2026-11-14），variant='danger' 除外。
 */

import { BTN, BTN_INVERT, DIALOG_CTA, DIALOG_STACK, DIALOG_STACK_BTN } from '@/components/common/btn'
import React from 'react'
import { useDialogExit } from '@/hooks/useDialogExit'
import { useEscClose } from '@/hooks/useEscClose'
import CloseButton from './CloseButton'
import { useSheetHandle } from './BottomSheet'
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
  cancelText?: string // 空字串＝不畫取消（只有一顆「我知道了」，X、點外面照樣關）
  cancelTextZh?: string
  onConfirm?: () => void // closeOnly 時不需要
  onCancel: () => void
  variant?: 'default' | 'danger'
  children?: React.ReactNode // 訊息下方的自訂內容
  confirmDisabled?: boolean
  closeOnly?: boolean
  confirmOnly?: boolean
  sheet?: boolean
  compactMobile?: boolean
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
  confirmOnly = false,
  sheet = false,
  compactMobile = false,
  wide = false,
  secondaryText,
  secondaryTextZh,
  onSecondary
}) => {
  const t = useT()
  // Enter＝確認；危險動作（刪除、取消訂單）要用點的。危險／純資訊的視窗也要佔住最上層（只是不做事）：
  // 疊在表單對話框上面時（例：修改組合裡按刪除），Enter 才不會被底下那個表單收走、直接存檔
  useEnterConfirm(isOpen, closeOnly || variant === 'danger' ? undefined : onConfirm, !confirmDisabled)
  useEscClose(isOpen, () => { if (!confirmOnly) onCancel() }, true)

  const { dragStyle, handle } = useSheetHandle(onCancel, 'md:hidden')
  const exitRef = useDialogExit() // 關掉時播反向動畫

  if (!isOpen) return null

  return createPortal(
    <div
      ref={exitRef}
      className={`dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 ${sheet ? 'max-md:items-end' : ''}`}
      onClick={confirmOnly ? undefined : onCancel}
    >
      {/* 對話框容器 */}
      <div
        className={`dialog-box relative bg-gray-darker border-[1.5px] border-gray-mid ${wide ? 'max-w-2xl' : 'max-w-lg'} w-full mx-4 max-h-[calc(100dvh-2rem)] flex flex-col rounded-2xl ${sheet ? 'dialog-sheet max-md:mx-0 max-md:max-h-[calc(100dvh-3rem)] max-md:border-0 max-md:rounded-b-none' : ''}`}
        style={sheet ? dragStyle : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        {sheet && handle}
        {/* 右上 X＝取消（2026-11-01 起所有彈窗統一）。
            手機（md 以下）彈窗內距一律 16px（2026-12-25 Bernard，前後台同；桌機 24）：左右、標題離頂、按鈕離內容與離底；
            X 離右 16、跟標題同一條中線（標題一行 19.6px → top 14） */}
        {!confirmOnly && <CloseButton onClick={onCancel} label={t('Close', '關閉')} className={`absolute top-6 right-6 max-md:top-3.5 max-md:right-4 ${sheet ? 'max-md:hidden' : ''}`} />}

        {/* 標題區（右邊留給 X：內距＋X 24＋8） */}
        <div className={`px-6 pt-6 pr-14 max-md:pl-4 ${sheet ? 'max-md:pt-1 max-md:pr-4' : 'max-md:pt-4 max-md:pr-12'}`}>
          <h2 className="text-sm text-white font-normal">{t(titleEn ?? title, title)}</h2>
        </div>

        {/* 內容區：只有一段文字時上下都 16（2026-12-07 Bernard：寫一樣的數字，不為了行高留白補成 18）；下面接的是清單、選項這類框時下距 24。
            比視窗高時只有這塊捲，標題與按鈕不動（2026-12-08 Bernard：組合零件很多時）；x 要寫 hidden，不然撐大點擊範圍的 after 會讓整塊左右晃。
            不畫捲軸（彈窗裡的清單一律不畫；2026-12-29 試過加上，Bernard 覺得怪、同日拿掉）。
            下距寫在捲動區外面（按鈕列的 pt）：捲動時內容被切在這塊的下緣，跟按鈕之間照樣隔 16／24（2026-12-18 Bernard：原本貼著按鈕） */}
        <div className={`px-6 max-md:px-4 pt-4 min-h-0 overflow-y-auto overflow-x-hidden ${sheet || compactMobile ? 'max-md:pt-3 max-md:overscroll-contain' : ''}`}>
          {message && (
            <p className="text-xs max-md:text-sm text-gray-light leading-relaxed whitespace-pre-line">
              {t(messageEn ?? message, message)}
            </p>
          )}
          {children}
        </div>

        {/* 按鈕區：沒有橫線、確認是實心鈕（btn.ts 的 DIALOG_CTA）；沒有按鈕（closeOnly）時只留內容的下距 */}
        {closeOnly ? <div className={children ? 'pt-6 max-md:pt-4' : 'pt-4'} /> : (
        <div className={`px-6 ${children ? 'pt-6 max-md:pt-4' : 'pt-4'} pb-6 max-md:px-4 flex justify-end items-center gap-6 max-md:shrink-0 ${DIALOG_STACK} ${sheet ? 'max-md:pb-[max(0.5rem,env(safe-area-inset-bottom))]' : !confirmOnly && cancelText ? 'max-md:pb-2' : 'max-md:pb-4'}`}>
          {/* 取消按鈕 */}
          {!confirmOnly && cancelText && <button
            onClick={onCancel}
            className={`text-gray-light ${BTN} ${DIALOG_STACK_BTN}`}
          >
            <span className="text-xs">{t(cancelText, cancelTextZh)}</span>
          </button>}

          {/* 第二個動作＋確認按鈕：兩顆實心鈕之間 12px。取消是純文字，手機下面只留 8px（字自己上下還有約 15px 留白） */}
          <div className="flex gap-3 max-md:flex-col-reverse">
            {!confirmOnly && onSecondary && (
              <button onClick={onSecondary} className={`${DIALOG_CTA} bg-gray-dark !text-white ${BTN_INVERT} enabled:hover:!text-black ${DIALOG_STACK_BTN}`}>
                <span className="text-xs">{t(secondaryText ?? '', secondaryTextZh ?? '')}</span>
              </button>
            )}
            <button
              onClick={onConfirm}
              disabled={confirmDisabled}
              autoFocus={confirmOnly}
              className={`${DIALOG_CTA} ${variant === 'danger' ? 'bg-error' : 'bg-white'} ${BTN} ${DIALOG_STACK_BTN} ${compactMobile && !sheet ? 'max-md:h-auto max-md:min-h-11 max-md:py-2 max-md:leading-tight' : ''}`}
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
