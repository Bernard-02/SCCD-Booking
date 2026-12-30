/**
 * 延期對話框
 * 用於訂單延期申請：送出的是「申請」，學生到系學會確認、學會通過後才成立（2026-11-14；沒確認就照原歸還日歸還）
 */

import { BTN, CHIP, DIALOG_CTA, SHEET_BOX, SHEET_CANCEL, SHEET_CTA, TAP, TIP, TIP_HIDDEN } from '@/components/common/btn'
import React, { useState, useEffect } from 'react'
import { useDialogExit } from '@/hooks/useDialogExit'
import CloseButton from '../common/CloseButton'
import { useSheetHandle } from '../common/BottomSheet'
import { createPortal } from 'react-dom'
import { fetchBlackouts, checkExtendItems, type ExtendCheckItem } from '../../services/ordersService'
import { useAuth } from '../../contexts/AuthContext'
import { useT } from '../../stores/langStore'
import { zipLines } from '../../data/siteContent'
import { formatYmd } from '../cart/cartHelpers'
import { useSiteContent } from '../../services/contentService'
import { useEnterConfirm } from '../../hooks/useEnterConfirm'
import { useEscClose } from '../../hooks/useEscClose'
import { useIsMobile } from '../../hooks/useIsMobile'

interface ExtendDialogProps {
  isOpen: boolean
  orderNumber: string
  typeLabel: { en: string; zh: string } // 訂單種類（設備・小量…），同訂單卡的標籤
  currentEndDate: string // 原歸還日
  onConfirm: (extendDays: number, itemIds: number[]) => void // 全勾＝整單延期；部分勾＝拆子單
  onCancel: () => void
}

const ExtendDialog: React.FC<ExtendDialogProps> = ({
  isOpen,
  orderNumber,
  typeLabel,
  currentEndDate,
  onConfirm,
  onCancel
}) => {
  const t = useT()
  const content = useSiteContent()
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [selectedDays, setSelectedDays] = useState(0)
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const [tip, setTip] = useState(false) // 右上角 info 的延期規則（觸控點一下開關）

  // 寒暑假封鎖（情境 11-a）：學生的延長區間不得跨入封鎖期；admin／staff 不受限，不載入（同 Calendar）
  const { currentUser } = useAuth()
  const isPrivileged = currentUser?.role === 'admin' || currentUser?.role === 'staff'
  const [blackouts, setBlackouts] = useState<{ start: Date; end: Date }[]>([])

  // 部分延期（情境 5＋8）：選定天數後逐品項查撞期，可勾選要延期的品項
  const [extendItems, setExtendItems] = useState<ExtendCheckItem[] | null>(null)
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set())

  // 手機分兩步（2026-12-29 Bernard：東西多的時候全塞在一起）：先選日期 → 再勾品項。只有一件的不用勾，選完日期直接送出。桌機照舊一頁
  const isMobile = useIsMobile()
  const [picking, setPicking] = useState(false) // 在第二步
  const itemsStep = isMobile && picking
  const hasNext = isMobile && !picking && extendItems?.length !== 1

  useEffect(() => {
    if (isOpen) {
      // 重置選擇狀態
      setSelectedIndex(null)
      setSelectedDays(0)
      setHoveredIndex(null)
      setTip(false)
      setExtendItems(null)
      setCheckedIds(new Set())
      setPicking(false)
      if (!isPrivileged) {
        fetchBlackouts().then(ranges => {
          setBlackouts(ranges.map(r => {
            const s = new Date(r.start); s.setHours(0, 0, 0, 0)
            const e = new Date(r.end); e.setHours(0, 0, 0, 0)
            return { start: s, end: e }
          }))
        })
      }
    }
  }, [isOpen, isPrivileged])

  // 天數變更 → 逐品項查該天數下有無撞期（可延的預設勾選、撞期的鎖定不可勾）
  useEffect(() => {
    if (!isOpen || selectedDays === 0) {
      setExtendItems(null)
      setCheckedIds(new Set())
      return
    }
    let alive = true
    checkExtendItems(orderNumber, selectedDays).then(items => {
      if (!alive) return
      setExtendItems(items)
      setCheckedIds(new Set((items ?? []).filter(i => i.extendable).map(i => i.id)))
    })
    return () => { alive = false }
  }, [isOpen, selectedDays, orderNumber])

  useEnterConfirm(isOpen, () => handlePrimary(), selectedDays > 0 && (hasNext ? !!extendItems : checkedIds.size > 0))
  useEscClose(isOpen, onCancel, true) // Esc 關閉＋鎖背景捲動

  const { dragStyle, handle } = useSheetHandle(onCancel, 'md:hidden') // 手機＝底部面板（2026-12-29 Bernard）
  const exitRef = useDialogExit() // 關掉時播反向動畫

  if (!isOpen) return null

  const today = new Date()
  const dueDate = new Date(currentEndDate)

  // 生成日期數字陣列（今天 + 原歸還日 + 後7天）
  const generateExtendDates = () => {
    const dates = []

    // 第1個：今天
    dates.push({
      date: new Date(today),
      day: today.getDate(),
      type: 'today',
      disabled: true,
      extendDays: 0
    })

    // 第2個：原歸還日
    dates.push({
      date: new Date(dueDate),
      day: dueDate.getDate(),
      type: 'due',
      disabled: true,
      extendDays: 0
    })

    // 第3-9個：原歸還日後7天；延長區間 [原歸還日+1, 新歸還日] 跨入封鎖期則灰化不可選
    for (let i = 1; i <= 7; i++) {
      const extendDate = new Date(dueDate)
      extendDate.setDate(dueDate.getDate() + i)
      extendDate.setHours(0, 0, 0, 0)
      const inBlackout = blackouts.some(r => extendDate >= r.start && dueDate < r.end)
      dates.push({
        date: extendDate,
        day: extendDate.getDate(),
        type: 'extend',
        disabled: inBlackout,
        extendDays: i
      })
    }

    return dates
  }

  const dates = generateExtendDates()

  // 新的歸還日（還沒選＝----/--/--，同 DateEditDialog）
  const newDueText = () => {
    if (selectedDays === 0) return '----/--/--'
    const d = new Date(dueDate)
    d.setDate(d.getDate() + selectedDays)
    return formatYmd(d)
  }
  // 原歸還日 → 新的歸還日的一段：標籤在日期左邊（手機標籤靠左、日期靠右），同 DateEditDialog 的 period
  const dateBlock = (label: string, text: string, color: string, cls = '') => (
    <div className={`flex items-center gap-4 max-md:w-full max-md:justify-between ${cls}`}>
      <span className="text-xs text-gray-light leading-tight whitespace-nowrap">{label}</span>
      <span className={`text-xl max-md:text-lg font-english whitespace-nowrap ${color}`}>{text}</span>
    </div>
  )

  // 處理日期點擊
  const handleDateClick = (index: number, extendDays: number) => {
    if (dates[index].disabled) return

    // 如果點擊已選擇的日期，取消選擇
    if (selectedIndex === index) {
      setSelectedIndex(null)
      setSelectedDays(0)
    } else {
      setSelectedIndex(index)
      setSelectedDays(extendDays)
    }
  }

  // 勾選切換（撞期品項鎖定不可勾）
  const toggleItem = (id: number) => {
    setCheckedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const isPartial =
    extendItems !== null && checkedIds.size > 0 && checkedIds.size < extendItems.length
  const canSend = selectedDays > 0 && checkedIds.size > 0

  // 處理確認
  const handleConfirm = () => {
    if (canSend) {
      onConfirm(selectedDays, [...checkedIds])
    }
  }

  // 主要鈕：手機第一步＝下一步（查完哪些能延才能按），其餘＝送出
  const handlePrimary = () => (hasNext ? setPicking(true) : handleConfirm())

  // 第二步的全選（只勾能延的）
  const extendableIds = (extendItems ?? []).filter(i => i.extendable).map(i => i.id)
  const allChecked = checkedIds.size === extendableIds.length

  const partialNote = isPartial && (
    <p className="text-xs text-gray-light mt-3 flex-shrink-0">
      {t(
        <>Partial extension: once the SA confirms, the checked items move to a sub-order and are extended; unchecked items are due on the original date (<span className="font-english">{dueDate.getMonth() + 1}/{dueDate.getDate()}</span>).</>,
        <>部分延期：系學會確認後，勾選品項拆為子單延期，未勾選品項照原歸還日（<span className="font-english">{dueDate.getMonth() + 1} 月 {dueDate.getDate()} 日</span>）歸還。</>
      )}
    </p>
  )

  // 獲取日期單元格的樣式類
  const getDateCellClasses = (index: number, isDisabled: boolean) => {
    let classes = 'text-left font-bold font-english tracking-tighter leading-none py-1 text-2xl relative max-md:flex-1 max-md:h-11 max-md:!px-0 max-md:flex max-md:items-center max-md:justify-center max-md:text-xl'

    classes += isDisabled ? ' cursor-not-allowed' : ' cursor-pointer'

    // 綠線樣式
    if (index === 0) {
      classes += ' extend-line-start'
    } else if (index === 1) {
      classes += ' extend-line-end'
    }

    // Hover 預覽樣式
    if (!isDisabled && hoveredIndex !== null && selectedIndex === null) {
      if (index === 2 && hoveredIndex >= 2) {
        classes += ' hover-preview'
      } else if (index > 2 && index < hoveredIndex) {
        classes += ' hover-preview-extend'
      } else if (index === hoveredIndex) {
        classes += ' hover-preview-end'
      }
    }

    // 選擇狀態樣式
    if (selectedIndex !== null) {
      if (index === 2 && selectedIndex > 2) {
        classes += ' in-range-extend'
      } else if (index > 2 && index < selectedIndex) {
        classes += ' in-range-extend'
      } else if (index === selectedIndex) {
        classes += ' end-date-extend'
      }
    }

    return classes
  }

  // 獲取日期單元格的padding樣式
  const getDateCellPadding = (index: number) => {
    if (index === 0) {
      return 'pr-4'
    } else if (index === 1) {
      return 'px-4 pl-4 pr-2'
    } else {
      return 'px-2'
    }
  }

  // 獲取日期顏色
  const getDateColor = (index: number, isDisabled: boolean) => {
    if (index === 0) {
      return 'text-yellow' // 第一個數字（今天）- 黃色
    } else if (index === 1) {
      return 'text-green' // 第二個數字（原歸還日）- 綠色
    } else if (isDisabled) {
      return 'text-gray-mid' // 封鎖期內的延期選項 - 灰色不可選
    } else {
      return 'text-white' // 其他數字（延期選項）- 白色
    }
  }

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 max-md:items-end"
      onClick={onCancel}
    >
      <div
        className={`dialog-box bg-gray-darker border-[1.5px] border-gray-mid rounded-2xl w-fit max-w-[calc(100vw-2rem)] max-h-[90dvh] flex flex-col ${SHEET_BOX}`}
        style={dragStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {handle}
        {/* 標題和關閉按鈕。只有中間內容捲、標題與按鈕不動（同 ConfirmDialog）——整個框捲的話，右上角延期規則的浮出框會被框切掉。
            下面不畫分隔線（2026-12-13 Bernard：規則收進 info 之後，標題下面直接是日期）。
            手機內距 16px（同 ConfirmDialog，2026-12-25 Bernard）：左右、離頂、按鈕離內容與離底 */}
        <div className="flex-shrink-0 px-6 pt-6 pb-4 max-md:px-4 max-md:pt-1 max-md:pb-2">
          <div className="flex items-start justify-between mb-4">
            <div className={`flex items-center gap-3 ${itemsStep ? '-mt-1' : ''}`}>
              {itemsStep && (
                <button type="button" onClick={() => setPicking(false)} aria-label={t('Back to dates', '返回選日期')} className={`inline-flex ${TAP} text-white ${BTN}`}>
                  <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
                </button>
              )}
              <h2 className="text-sm text-white">
                {itemsStep ? t('Items to extend', '勾選要延期的品項') : t('Extend', '延期')}
              </h2>
            </div>
            <div className="flex items-center gap-5 -mt-1">
              {/* 延期規則收進 info（2026-12-13 Bernard，原本是內容最上面一個「延期規則 ⌄」展開）：同 DateEditDialog 右上角——
                  滑鼠移上去出現、觸控點一下開關；框往下開、靠右對齊。文字從 site_content 讀（後台「文字內容」頁可改），實際天數限制在程式裡 */}
              <div className="relative group flex" onMouseLeave={() => setTip(false)}>
                <button
                  type="button"
                  onClick={() => setTip(v => !v)}
                  aria-label={t('Extension rules', '延期規則')}
                  aria-expanded={tip}
                  className="relative flex items-center justify-center w-6 h-6 text-white after:absolute after:-inset-2.5 cursor-default"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">info</span>
                </button>
                <div role="tooltip" className={`absolute top-full right-0 mt-3 w-max max-w-[min(24rem,calc(100vw-7rem))] px-3 py-2 bg-gray-dark text-white text-xs rounded-xl origin-top-right ${TIP} pointer-events-none z-10 ${tip ? '' : TIP_HIDDEN}`}>
                  <ol className="space-y-1">
                    {zipLines(content('extend.rules')).map(({ en, zh }, i) => (
                      <li key={i} className="flex gap-2 leading-normal">
                        <span className="flex-shrink-0 min-w-4 font-english">{i + 1}.</span>
                        <p>{t(en, zh)}</p>
                      </li>
                    ))}
                  </ol>
                  <p className="text-gray-light leading-normal mt-2">{t(content('extend.example').en, content('extend.example').zh)}</p>
                </div>
              </div>
              <CloseButton onClick={onCancel} label={t('Close', '關閉')} className="max-md:hidden" />
            </div>
          </div>

          {/* 第二步：訂單號碼與標籤換成選好的日期，不用回上一步確認 */}
          {itemsStep ? (
            <div className="flex items-center gap-2 text-lg max-[374px]:text-md text-gray-light whitespace-nowrap">
              <span className="text-xs">{t('Return date', '歸還日')}</span>
              <span className="font-english">{formatYmd(dueDate)}</span>
              <span className="material-symbols-outlined" style={{ fontSize: '20px' }} aria-hidden="true">arrow_forward</span>
              <span className="font-english text-white">{newDueText()}</span>
            </div>
          ) : (<>
          {/* 訂單號碼 */}
          <div className="text-xs text-gray-light">
            <span>{t('Order', '訂單號碼')}</span>:{' '}
            <span className="font-english text-white">{orderNumber}</span>
          </div>
          {/* 訂單種類標籤（2026-12-13 Bernard，同訂單卡、DateEditDialog 的合併標籤） */}
          <span className={`${CHIP} bg-gray-dark text-white mt-3`}>{t(typeLabel.en, typeLabel.zh)}</span>
          </>)}
        </div>

        {/* 內容區（最後一塊的 mb-6＝離按鈕 24px；手機的 16 寫在按鈕列，捲動時內容才不會貼著按鈕） */}
        <div key={String(itemsStep)} className={`min-h-0 flex flex-col overflow-y-auto overflow-x-hidden px-6 pt-6 max-md:px-4 ${itemsStep ? 'max-md:pt-2' : ''}`}>
          {!itemsStep && (<>
          {/* 日期選擇器（置中） */}
          <div className="flex justify-center mb-6 flex-shrink-0">
            {/* 手機：九個數字平均分滿整排（原本照內距排，375 寬會被切掉）、每格 44px 高 */}
            <div className="max-md:w-full">
              <div className="flex items-center">
                {dates.map((date, index) => (
                  <div
                    key={index}
                    className={`${getDateCellClasses(index, date.disabled)} ${getDateCellPadding(index)} ${getDateColor(index, date.disabled)}`}
                    onClick={() => !date.disabled && handleDateClick(index, date.extendDays)}
                    onMouseEnter={() => !date.disabled && setHoveredIndex(index)}
                    onMouseLeave={() => setHoveredIndex(null)}
                  >
                    <div className="date-number-wrapper">
                      <span className="date-number-text">{date.day}</span>
                      <span className="date-number-hidden">{date.day}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 原歸還日 → 新的歸還日（2026-12-13 Bernard：原本一行「申請延期 N 天，到系學會確認後新的歸還日是…」，改成同 DateEditDialog 左舊（灰）右新（白）、箭頭在中間；
              「到系學會確認才成立」在右上角規則、送出後的 toast 與訂單卡上都有）。手機一段一行、不畫箭頭 */}
          <div className="flex-shrink-0 flex items-center gap-6 mb-6 max-md:last:mb-0 max-md:flex-col max-md:items-start max-md:gap-2">
            {dateBlock(t('Original return date', '原歸還日'), formatYmd(dueDate), 'text-gray-light', 'md:flex-1')}
            <span className="material-symbols-outlined text-gray-light max-md:!hidden" aria-hidden="true">arrow_forward</span>
            {dateBlock(t('New return date', '新歸還日'), newDueText(), 'text-white', 'md:flex-1 md:justify-end')}
          </div>
          </>)}

          {/* 品項勾選（部分延期，情境 5＋8）：選定天數後顯示各品項可否延期 */}
          {/* 只有一件就不列勾選（勾掉就沒東西可延）；那一件撞期時仍要顯示原因 */}
          {selectedDays > 0 && !hasNext && extendItems && (extendItems.length > 1 || extendItems[0]?.extendable === false) && (
            // 只有品項那塊自己捲（2026-12-29 Bernard），日期、全選、部分延期說明不動；視窗很矮時桌機至少留三列高，放不下才整塊一起捲
            <div className={`min-h-0 flex flex-col mb-6 max-md:mb-0 ${extendItems.length > 3 ? 'md:min-h-44' : 'md:flex-shrink-0'}`}>
              {extendItems.length > 1 && !isMobile && (
                <p className="text-xs text-gray-light mb-2 flex-shrink-0">
                  <span>{t('Items to extend', '勾選要延期的品項')} <span className="font-english">({checkedIds.size}/{extendItems.length})</span></span>
                </p>
              )}
              {itemsStep && extendableIds.length > 1 && (
                <label className="flex items-center gap-3 h-11 flex-shrink-0 text-sm text-white cursor-pointer">
                  <input
                    type="checkbox"
                    className="custom-checkbox flex-shrink-0"
                    checked={allChecked}
                    onChange={() => setCheckedIds(new Set(allChecked ? [] : extendableIds))}
                  />
                  {t('Select all', '全選')}
                </label>
              )}
              {/* 左邊負邊距、上下 4px：鍵盤焦點框不會被捲動的框切掉 */}
              <div className="min-h-0 overflow-y-auto flex flex-col gap-2 -ml-6 pl-6 -my-1 py-1 max-md:gap-0 max-md:-mx-4 max-md:px-4 max-md:my-0 max-md:py-0 *:flex-shrink-0">
                {extendItems.map(item => (
                  <label
                    key={item.id}
                    className={`flex items-center gap-3 text-xs max-md:min-h-11 max-md:text-sm ${
                      item.extendable ? 'text-white cursor-pointer' : 'text-gray-light cursor-not-allowed order-1 max-md:py-2'
                    }`}
                  >
                    {extendItems.length > 1 && (
                      <input
                        type="checkbox"
                        className={`custom-checkbox flex-shrink-0 ${item.extendable ? '' : 'opacity-20'}`}
                        checked={checkedIds.has(item.id)}
                        disabled={!item.extendable}
                        onChange={() => toggleItem(item.id)}
                      />
                    )}
                    {/* 不能延的：排在最後、名稱灰字、原因紅字不變淡（手機原因在名稱下面） */}
                    <span className="flex gap-3 max-md:flex-col max-md:gap-1">
                      <span className="font-chinese">{item.name}</span>
                      {!item.extendable && (
                        <span className="text-error max-md:text-xs">
                          {t('Booked by someone else during the extension', '延長期間已被預約')}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
              {partialNote}
            </div>
          )}
        </div>

        {/* 按鈕（沒有橫線、送出是實心鈕） */}
        <div className="flex-shrink-0 px-6 pb-6 max-md:px-4 max-md:py-4">
          <div className="flex justify-end max-md:justify-between items-center gap-6">
            {/* 取消按鈕 */}
            <button
              onClick={onCancel}
              className={`text-gray-light ${BTN} ${SHEET_CANCEL}`}
            >
              <span className="font-english text-xs">
                {t('Cancel', '取消')}
              </span>
            </button>

            {/* 送出按鈕 */}
            <button
              onClick={handlePrimary}
              disabled={hasNext ? selectedDays === 0 || !extendItems : !canSend}
              className={`${DIALOG_CTA} bg-white ${BTN} ${SHEET_CTA}`}
            >
              <span className="font-english text-xs">
                {hasNext ? t('Next', '下一步') : <>{t('Send', '送出')}{selectedDays > 0 && extendItems && extendItems.length > 1 && ` (${checkedIds.size})`}</>}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default ExtendDialog
