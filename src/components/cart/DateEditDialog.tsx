/**
 * 日期編輯對話框
 * 用於編輯過期訂單的日期
 * 手機（md 以下）＝從底部滑上來的面板（2026-12-29 Bernard），同日期列的日曆面板：把手、月份直排往下捲、只有日曆那塊捲
 */

import { BTN, CHIP, DIALOG_CTA, SHEET_BOX, SHEET_CANCEL, SHEET_CTA, TIP, TIP_HIDDEN } from '@/components/common/btn'
import React, { useState } from 'react'
import { useDialogExit } from '@/hooks/useDialogExit'
import { useIsMobile } from '@/hooks/useIsMobile'
import CloseButton from '../common/CloseButton'
import { useSheetHandle } from '../common/BottomSheet'
import { createPortal } from 'react-dom'
import Calendar from '../Calendar'
import { formatDate, formatYmd, toDateKey } from './cartHelpers'
import { useAuth } from '../../contexts/AuthContext'
import { maxRentalDays } from '../../utils/gradeUtils'
import { maxStartDate, minEndDate, minStartDate } from '../../utils/timeUtils'
import { lateReturnMsg } from '../../hooks/useCart'
import { useT } from '../../stores/langStore'
import { useEnterConfirm } from '../../hooks/useEnterConfirm'
import { useEscClose } from '../../hooks/useEscClose'

interface DateEditDialogProps {
  isOpen: boolean
  currentStartDate: string
  currentEndDate: string
  bookingType: 'little' | 'mass-personal' | 'mass-group'
  category?: 'equipment' | 'space'
  onConfirm: (newStartDate: string, newEndDate: string) => void
  onCancel: () => void
}

const DateEditDialog: React.FC<DateEditDialogProps> = ({
  isOpen,
  currentStartDate,
  currentEndDate,
  bookingType,
  category,
  onConfirm,
  onCancel
}) => {
  const t = useT()
  const { currentUser } = useAuth()
  const [startDate, setStartDate] = useState<Date | null>(null)
  const [endDate, setEndDate] = useState<Date | null>(null)
  const [late, setLate] = useState(false)
  const [tip, setTip] = useState(false) // 右上角 info 的說明（觸控點一下開關）
  useEnterConfirm(isOpen, () => handleConfirm(), !!startDate && !!endDate)
  useEscClose(isOpen, onCancel, true) // Esc 關閉＋鎖背景捲動

  const isMobile = useIsMobile()
  const { dragStyle, handle } = useSheetHandle(onCancel, 'md:hidden')
  const exitRef = useDialogExit() // 關掉時播反向動畫

  if (!isOpen) return null

  const handleDateSelect = (newStart: Date | null, newEnd: Date | null) => {
    // 過了今天最後營業時間，歸還日不能是今天：留著起租日，下面的提示換成原因（toast 會被對話框蓋住）
    const late = !!newEnd && newEnd < minEndDate()
    setLate(late)
    setStartDate(newStart)
    setEndDate(late ? null : newEnd)
  }

  const handleConfirm = () => {
    if (startDate && endDate) {
      onConfirm(toDateKey(startDate), toDateKey(endDate))
    }
  }

  const isConfirmDisabled = !startDate || !endDate

  // 類別＋租借類型併成一個標籤（同清單頁 CartList：設備・小量／空間・團體，2026-12-03 Bernard）
  const cat = category ?? 'equipment'
  const [catEn, catZh] = cat === 'space' ? ['Space', '空間'] : ['Equipment', '設備']
  const [typeEn, typeZh] = cat === 'space'
    ? (bookingType === 'little' ? ['Personal', '個人'] : ['Group', '團體'])
    : (bookingType === 'little' ? ['Light', '小量'] : ['Mass', '大量'])
  // 一段時段＝小字標籤＋右邊直接接大的日期，上下置中（同日期列 DatePickerBar 的「起租日 2026/12/07」，2026-12-03 Bernard）；
  // 手機一段一行：標籤靠左、日期靠右（面板的高度留給日曆）
  const period = (label: string, s: string, e: string, color: string, cls = '') => (
    <div className={`flex items-center gap-4 max-md:gap-2 max-md:w-full max-md:justify-between ${cls}`}>
      <span className="text-xs text-gray-light leading-tight whitespace-nowrap">{label}</span>
      <span className={`text-xl max-md:text-lg font-english whitespace-nowrap ${color}`}>{s} - {e}</span>
    </div>
  )

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 max-md:items-end"
      onClick={onCancel}
    >
      {/* 左右邊距：手機貼齊兩邊（面板）；md 以上 64px，同桌機（1280 寬時 max-w-6xl 剛好留 64px），平板寬度也不會貼著兩邊（2026-12-03 Bernard） */}
      <div
        className={`dialog-box bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl max-w-6xl w-full md:mx-16 max-h-full overflow-y-auto flex flex-col max-md:h-dvh ${SHEET_BOX}`}
        style={dragStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {handle}
        {/* 標題區：標題＋右上角 info、關閉；下面標籤。過了今天最後營業時間才在標籤下面多一行原因（警示不收起來）。
            手機內距 16px（同 ConfirmDialog，2026-12-25 Bernard）：左右、離頂、按鈕離內容與離底 */}
        <div className="px-6 pt-6 pb-4 max-md:px-4 max-md:pt-1 max-md:pb-2">
          <div className="flex items-start justify-between mb-4 max-md:mb-2">
            <h2 className="text-sm text-white">
              <span>{t('Edit Date', '編輯日期')}</span>
            </h2>
            <div className="flex items-center gap-5 -mt-1">
              {/* 缺貨提醒收進 info（2026-12-03 Bernard，原本是標籤下面一行黃字）：滑鼠移上去出現；觸控沒有 hover，點一下開關。
                  框往下開、靠右對齊（對話框會捲，往上開會被切掉），寬度最多 18rem、手機扣掉兩邊留白不超出對話框。gap-5＝兩顆撐大的點擊範圍剛好不重疊 */}
              <div className="relative group flex" onMouseLeave={() => setTip(false)}>
                <button
                  type="button"
                  onClick={() => setTip(v => !v)}
                  aria-label={t('About changing dates', '改日期的說明')}
                  aria-expanded={tip}
                  className="relative flex items-center justify-center w-6 h-6 text-white after:absolute after:-inset-2.5 cursor-default"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">info</span>
                </button>
                <div role="tooltip" className={`absolute top-full right-0 mt-3 w-max max-w-[min(18rem,calc(100vw-7rem))] px-3 py-2 bg-gray-dark text-white text-xs rounded-xl origin-top-right ${TIP} pointer-events-none z-10 ${tip ? '' : TIP_HIDDEN}`}>
                  {t('After updating the date, items may become out of stock.', '更新日期後，部分設備可能缺貨。')}
                </div>
              </div>
              <CloseButton onClick={onCancel} label={t('Close', '關閉')} className="max-md:hidden" />
            </div>
          </div>
          <span className={`${CHIP} bg-gray-dark text-white`}>{t(`${catEn} · ${typeEn}`, `${catZh}・${typeZh}`)}</span>
          {late && <p className="mt-3 text-xs text-yellow">{lateReturnMsg()}</p>}
        </div>

        {/* 日曆區 */}
        <div className="px-8 max-md:px-4 pb-4 max-md:pb-0 max-md:flex-1 max-md:min-h-56 max-md:flex max-md:flex-col">
          <Calendar
            startDate={startDate}
            endDate={endDate}
            onDateSelect={handleDateSelect}
            minSelectableDate={minStartDate(category ?? 'equipment', bookingType)}
            maxStartDate={maxStartDate(currentUser?.role)}
            maxDays={maxRentalDays(category ?? 'equipment', currentUser?.year)}
            variant={isMobile ? 'scroll' : 'dialog'}
            originalStartDate={currentStartDate}
            originalEndDate={currentEndDate}
          />
        </div>

        {/* 原始時段 → 新的時段（2026-12-03 Bernard）：一行＝「原始時段」大日期 → 「新的時段」大日期，左舊（灰）右新（白），箭頭在正中間，不加框。
            xl 以下一行放不下兩段大日期，改上下排、箭頭朝下 */}
        <div className="px-6 pb-6 max-md:px-4 max-md:py-6">
          <div className="flex items-center gap-6 max-xl:flex-col max-xl:items-start max-xl:gap-3 max-md:gap-2">
            {period(t('Original Date', '原始時段'), formatDate(currentStartDate), formatDate(currentEndDate), 'text-gray-light', 'xl:flex-1')}
            <span className="material-symbols-outlined text-gray-light max-xl:rotate-90 max-md:!hidden" aria-hidden="true">arrow_forward</span>
            {period(t('New Date', '新的時段'), startDate ? formatYmd(startDate) : '----/--/--', endDate ? formatYmd(endDate) : '----/--/--', 'text-white', 'xl:flex-1 xl:justify-end')}
          </div>
        </div>

        {/* 按鈕區（沒有橫線、確認是實心鈕）；手機同日期列的日曆面板：左取消、右 44px 膠囊 */}
        <div className="px-6 pb-6 max-md:px-4 max-md:pb-4 flex justify-end max-md:justify-between items-center gap-6">
          <button
            onClick={onCancel}
            className={`text-gray-light ${BTN} ${SHEET_CANCEL}`}
          >
            <span className="text-xs">{t('Cancel', '取消')}</span>
          </button>
          <button
            onClick={handleConfirm}
            disabled={isConfirmDisabled}
            className={`${DIALOG_CTA} bg-white ${BTN} ${SHEET_CTA}`}
          >
            <span className="text-xs">{t('Confirm', '確認')}</span>
          </button>
        </div>
      </div>

    </div>,
    document.body
  )
}

export default DateEditDialog
