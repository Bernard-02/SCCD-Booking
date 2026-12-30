/**
 * 日曆組件
 * 從 calendar-generator.js 遷移
 */

import { BTN } from '@/components/common/btn'
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { toDateKey } from './cart/cartHelpers'
import { fetchBlackouts } from '../services/ordersService'
import { lastBookableDay } from '../utils/timeUtils'
import { useAuth } from '../contexts/AuthContext'
import { useT } from '../stores/langStore'
import { useIsMobile } from '../hooks/useIsMobile'

interface CalendarProps {
  startDate: Date | null
  endDate: Date | null
  onDateSelect: (startDate: Date | null, endDate: Date | null) => void
  isMobile?: boolean
  minSelectableDate?: Date
  /** 最遠可選的起租日；歸還日不受限，由 maxDays 管 */
  maxStartDate?: Date
  maxDays?: number
  // compact＝後台篩選的下拉月曆：小字、單月（搭配 isMobile）、翻月不受今天限制
  // scroll＝lg 以下日期列的日曆面板（DatePickerBar）：本月起直排往下捲、沒有翻月箭頭，星期列固定在上面
  variant?: 'default' | 'dialog' | 'compact' | 'scroll'
  /** scroll：所在的面板開著沒（面板一直掛著時要傳）；每次打開捲到第一個能選的那一週 */
  open?: boolean
  originalStartDate?: string
  originalEndDate?: string
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]
const MONTH_NAMES_ZH = [
  '一月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '十一月', '十二月'
]

// 日期區固定顯示的行數；6 是任何月份可能的最大行數，固定成 6 讓 month title 永遠不位移
const MIN_CALENDAR_ROWS = 6

// 用不可見的佔位格補滿到指定行數，讓每個月的日期區高度一致（佔位格高度與真實日期格相同）
const padToRows = (cells: JSX.Element[], rows: number, cellCls: string): JSX.Element[] => {
  const padded = [...cells]
  for (let i = padded.length; i < rows * 7; i++) {
    padded.push(
      <div
        key={`pad-${i}`}
        aria-hidden
        className={cellCls}
      >
        <div className="date-number-wrapper">
          <span className="date-number-text invisible">0</span>
        </div>
      </div>
    )
  }
  return padded
}

const Calendar: React.FC<CalendarProps> = ({
  startDate,
  endDate,
  onDateSelect,
  isMobile: isMobileProp = false,
  minSelectableDate,
  maxStartDate,
  maxDays = 30,
  variant = 'default',
  open = true,
  originalStartDate,
  originalEndDate
}) => {
  const isMobile = useIsMobile() || isMobileProp // 手機一律單月，呼叫端不用傳
  const t = useT()
  // compact 從已選的起日那個月開始顯示（後台篩過去的區間）；前台維持從本月開始
  const [currentDate, setCurrentDate] = useState<Date>(() => (variant === 'compact' && startDate) || new Date())
  const [hoveredDate, setHoveredDate] = useState<Date | null>(null)
  // compact：點標題切到「選年月」畫面
  const [picker, setPicker] = useState<{ year: number } | null>(null)
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // 寒暑假封鎖（情境 11-a）：學生不可選封鎖區間內的日期；admin／staff 不受限，不載入。
  const { currentUser } = useAuth()
  const [blackouts, setBlackouts] = useState<{ start: Date; end: Date }[]>([])
  const isPrivileged = currentUser?.role === 'admin' || currentUser?.role === 'staff'
  useEffect(() => {
    if (isPrivileged) return
    let alive = true
    fetchBlackouts().then(ranges => {
      if (!alive) return
      setBlackouts(ranges.map(r => {
        const s = new Date(r.start); s.setHours(0, 0, 0, 0)
        const e = new Date(r.end); e.setHours(0, 0, 0, 0)
        return { start: s, end: e }
      }))
    })
    return () => { alive = false }
  }, [isPrivileged])

  // scroll：打開時直接從第一個能選的那一週開始（2026-12-29 Bernard：月底打開前面幾排都是灰的）；寒暑假抓到後再對一次
  const scrollRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = scrollRef.current
    const cell = box?.querySelector('.cursor-pointer[data-date]')
    if (!open || !box || !cell) return
    const title = box.querySelector('[data-month]')!.getBoundingClientRect().height // 月份黏在上緣，讓出它的高度
    box.scrollTop += cell.getBoundingClientRect().top - box.getBoundingClientRect().top - title
  }, [open, blackouts])

  const isBlackout = (dateOnly: Date): boolean =>
    blackouts.some(r => dateOnly >= r.start && dateOnly <= r.end)
  // 租借區間與任一封鎖區間重疊（擋跨越封鎖的起訖選擇）
  const rangeHitsBlackout = (start: Date, end: Date): boolean =>
    blackouts.some(r => start <= r.end && end >= r.start)

  // 計算有效的最小可選日期
  const getMinAllowedDate = () => {
    const base = minSelectableDate ? new Date(minSelectableDate) : new Date(today)
    base.setHours(0, 0, 0, 0)
    return base
  }

  const minAllowedDate = getMinAllowedDate()

  // 日期格字級：前台整頁 3.5rem、對話框 3rem、後台下拉 compact 1rem。一律置中（欄等寬、左右對稱；桌機原本靠左，2026-11-30 Bernard 改）
  const cellSize = variant === 'compact' ? 'text-sm' : isMobile || variant === 'scroll' ? 'text-xl' : variant === 'dialog' ? 'text-[length:min(3rem,5.2cqw)]' : 'text-[length:min(3.5rem,5.6cqw)]'
  const cellCls = `text-center text-white ${cellSize} font-bold font-english tracking-tighter leading-none py-1 min-w-0`

  // 比較兩個日期是否相同
  const isSameDay = (date1: Date | null, date2: Date | null): boolean => {
    if (!date1 || !date2) return false
    return date1.getTime() === date2.getTime()
  }

  // 處理日期點擊
  const handleDateClick = (clickedDate: Date) => {
    if (startDate && endDate) {
      // 已經有完整範圍，重新開始選擇起租日
      onDateSelect(clickedDate, null)
    } else if (!startDate) {
      // 沒有起租日，設置起租日
      onDateSelect(clickedDate, null)
    } else if (startDate && clickedDate >= startDate) {
      // 檢查日期範圍是否超過最大天數限制
      const daysDifference = Math.ceil((clickedDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))

      if (daysDifference <= maxDays && !rangeHitsBlackout(startDate, clickedDate)) {
        // 有起租日且範圍在最大天數內、且未跨越封鎖區間，設置歸還日
        onDateSelect(startDate, clickedDate)
      }
      // 超過最大天數或跨越封鎖區間，不執行任何動作
    } else {
      // 如果選擇的日期早於起租日，重新設置起租日
      onDateSelect(clickedDate, null)
    }
  }

  // 生成月曆
  const generateMonthCalendar = (displayDate: Date) => {
    const month = displayDate.getMonth()
    const year = displayDate.getFullYear()
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)

    const firstDayOfWeek = firstDay.getDay() // 0=Sunday
    const daysInMonth = lastDay.getDate()

    const startDateOfCalendar = new Date(firstDay)
    startDateOfCalendar.setDate(startDateOfCalendar.getDate() - firstDayOfWeek)

    const totalNeededCells = firstDayOfWeek + daysInMonth
    const rowsNeeded = Math.ceil(totalNeededCells / 7)

    const weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

    // 生成星期標題行
    const weekdayCells: JSX.Element[] = []
    weekdays.forEach((day, index) => {
      weekdayCells.push(
        <div
          key={`weekday-${index}`}
          className={cellCls}
        >
          {day}
        </div>
      )
    })

    // 生成日期格子
    const dateCells: JSX.Element[] = []
    let currentDateIterator = new Date(startDateOfCalendar)

    // 生成所需數量的日期格子（rowsNeeded週 x 7天）
    for (let i = 0; i < rowsNeeded * 7; i++) {
      const dayNumber = currentDateIterator.getDate()
      const isCurrentMonth = currentDateIterator.getMonth() === month

      if (isCurrentMonth) {
          const currentDateOnly = new Date(currentDateIterator)
          currentDateOnly.setHours(0, 0, 0, 0)

          // 檢查是否為過期日期範圍和有效日期範圍（改日期視窗會傳原始日期）
          let isExpiredRange = false
          let isValidRange = false
          if (originalStartDate && originalEndDate) {
            const origStart = new Date(originalStartDate)
            origStart.setHours(0, 0, 0, 0)
            const origEnd = new Date(originalEndDate)
            origEnd.setHours(0, 0, 0, 0)

            // 如果日期在原始範圍內，且早於今天，則為過期範圍（黃色）
            if (currentDateOnly >= origStart && currentDateOnly <= origEnd && currentDateOnly < today) {
              isExpiredRange = true
            }
            // 如果日期在原始範圍內，且從今天開始，且用戶還沒選擇新日期，則為有效範圍（綠色）
            else if (!startDate && currentDateOnly >= origStart && currentDateOnly <= origEnd && currentDateOnly >= today) {
              isValidRange = true
            }
          }

          // 使用 minAllowedDate 判斷是否為過去/不可選日期
          const isPastDate = currentDateOnly < minAllowedDate

          // 寒暑假封鎖日期：與過去日期同等處理（灰色、不可點選）
          const isBlocked = isBlackout(currentDateOnly)

          // 檢查是否超過最大天數範圍
          let isOutOfRange = false
          if (startDate && !endDate) {
            // 使用 startDate 計算範圍
            const baseDate = startDate
            const daysDifference = Math.ceil((currentDateOnly.getTime() - baseDate!.getTime()) / (1000 * 60 * 60 * 24))
            // 跨過寒暑假的歸還日也不能選（原本看起來能選、點了沒反應）
            isOutOfRange = daysDifference > maxDays || rangeHitsBlackout(startDate, currentDateOnly)
          } else if (maxStartDate) {
            isOutOfRange = currentDateOnly > maxStartDate
          }

          const isToday = currentDateOnly.getTime() === today.getTime()

          const isStartDate = startDate && isSameDay(currentDateOnly, startDate)
          const isEndDate = endDate && isSameDay(currentDateOnly, endDate)
          const isSameDaySelected = startDate && endDate && isSameDay(startDate, endDate) && isSameDay(currentDateOnly, startDate)
          const isInRange = startDate && endDate && currentDateOnly > startDate && currentDateOnly < endDate

          // 檢查是否在 hover 預覽範圍內
          const isInHoverRange = startDate && !endDate && hoveredDate &&
            currentDateOnly >= startDate && currentDateOnly <= hoveredDate &&
            hoveredDate >= startDate

          // 選好整段之後，起租日上限（最遠 30 天）之後的日子不能再當新的起租日（isOutOfRange），但選中的那段照樣亮、只是不能點
          // （2026-12-03 Bernard：選了 12/25–1/31，1/3 之後整段是灰的，看起來像沒選到）
          const isSelectedPast = isOutOfRange && !isPastDate && !isBlocked && !!startDate && !!endDate && currentDateOnly >= startDate && currentDateOnly <= endDate

          let dateClasses = cellCls

          if (isExpiredRange) {
            // 過期範圍：黃色，不可選擇
            dateClasses += ' expired-date'
          } else if ((isPastDate || isOutOfRange || isBlocked) && !isSelectedPast) {
            dateClasses += ' disabled-date'
          } else {
            dateClasses += isSelectedPast ? ' cursor-not-allowed' : ' cursor-pointer'
            // 有效範圍（綠色標記）
            if (isValidRange) {
              dateClasses += ' valid-range'
            }
            if (isToday) dateClasses += ' today'
            if (isSameDaySelected) dateClasses += ' same-day-selected'
            else if (isStartDate) {
              dateClasses += ' start-date'
              if (!endDate || (startDate && isSameDay(startDate, endDate))) {
                dateClasses += ' only-start'
              }
              // 如果在 hover 預覽範圍內，添加 hover-preview class
              if (isInHoverRange) dateClasses += ' hover-preview'
            } else if (isEndDate) dateClasses += ' end-date'
            else if (isInRange) dateClasses += ' in-range'
            else if (isInHoverRange) dateClasses += ' hover-preview'
          }

          dateCells.push(
            <div
              key={`date-${i}`}
              className={dateClasses}
              data-date={toDateKey(currentDateOnly)}
              onClick={() => !isPastDate && !isOutOfRange && !isExpiredRange && !isBlocked && handleDateClick(currentDateOnly)}
              onMouseEnter={() => !isPastDate && !isOutOfRange && !isExpiredRange && !isBlocked && setHoveredDate(currentDateOnly)}
              onMouseLeave={() => setHoveredDate(null)}
            >
              <div className="date-number-wrapper">
                <span className="date-number-text">{dayNumber}</span>
                <span className="date-number-hidden">{dayNumber}</span>
              </div>
            </div>
          )
        } else {
          // 其他月份的日期：空白
          dateCells.push(
            <div
              key={`empty-${i}`}
              className={cellCls}
            />
          )
        }

        currentDateIterator.setDate(currentDateIterator.getDate() + 1)
    }

    return {
      title: `${year} ${t(MONTH_NAMES[month], MONTH_NAMES_ZH[month])}`,
      weekdayCells,
      dateCells,
      rowsNeeded
    }
  }

  // 導航按鈕狀態（compact：往前到 minAllowedDate 那個月為止、往後不限）
  const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth()
  const canGoPrev = () => {
    if (variant === 'compact') return monthIndex(currentDate) > monthIndex(minAllowedDate)
    const currentMonth = today.getMonth()
    const currentYear = today.getFullYear()
    return (
      currentDate.getFullYear() > currentYear ||
      (currentDate.getFullYear() === currentYear && currentDate.getMonth() > currentMonth)
    )
  }

  // 前台列到租得到的最後一天那個月（lastBookableDay）
  const maxMonthIndex = variant === 'compact' ? monthIndex(today) + 2 : monthIndex(lastBookableDay(maxStartDate, maxDays, blackouts))
  const canGoNext = () => {
    if (variant === 'compact') return monthIndex(currentDate) < maxMonthIndex
    return monthIndex(currentDate) + (isMobile ? 0 : 1) < maxMonthIndex // 桌機一次兩個月
  }

  const handlePrevMonth = () => {
    if (canGoPrev()) {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))
    }
  }

  const handleNextMonth = () => {
    if (canGoNext()) {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1)) // 從 1 號算：31 號直接加一個月會跳過小月
    }
  }

  // scroll：月份範圍同桌機翻得到的（本月～maxMonthIndex），該月幾行就幾行。星期列固定在上面、只有月份那塊捲
  // （不用 sticky：捲上去的數字會從星期列上面透出來）；外層要是 flex 直排、給高度。每欄置中、月份置中（2026-11-30）。
  // 星期列下面固定留 16px，捲上去的數字不會貼著它（2026-12-28 Bernard，原本 8）；第一個月的上距少 8，沒捲的時候位置不變
  if (variant === 'scroll') {
    const months = Array.from({ length: maxMonthIndex - monthIndex(today) + 1 }, (_, i) => generateMonthCalendar(new Date(today.getFullYear(), today.getMonth() + i, 1)))
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="flex-shrink-0 grid grid-cols-7 gap-1 pt-2 pb-4">{months[0].weekdayCells}</div>
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pb-6">
          {months.map(m => (
            <div key={m.title} className="pt-4 first:pt-2">
              {/* 月份黏在上緣（底色＝面板），捲到月中也知道是哪個月 */}
              <div data-month className="sticky top-0 z-10 bg-gray-darker text-white text-sm font-english text-center pb-4">{m.title}</div>
              <div className="grid grid-cols-7 gap-1 auto-rows-[2.75rem]">{m.dateCells}</div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  // 桌面版：雙月顯示
  if (!isMobile) {
    const firstMonth = generateMonthCalendar(currentDate)
    const nextMonthDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1)
    const secondMonth = generateMonthCalendar(nextMonthDate)

    // 兩個月取較大行數，且至少 MIN_CALENDAR_ROWS 行，讓日期區高度恆定、month title 不位移
    const displayRows = Math.max(firstMonth.rowsNeeded, secondMonth.rowsNeeded, MIN_CALENDAR_ROWS)
    const firstCells = padToRows(firstMonth.dateCells, displayRows, cellCls)
    const secondCells = padToRows(secondMonth.dateCells, displayRows, cellCls)

    const prevButtonClasses = `nav-arrow prev text-white text-xl select-none ${BTN}`
    const nextButtonClasses = `nav-arrow next text-white text-xl select-none ${BTN}`

    const monthTitleSize = variant === 'dialog' ? 'text-md' : 'text-xl'
    const calendarPadding = variant === 'dialog' ? 'pb-4' : 'pb-8'

    return (
      <div className="w-full @container">
        <div className="flex gap-12">
          {/* 左側月份 */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className={`flex justify-between items-center ${calendarPadding}`}>
              <div className="flex items-center gap-4">
                <button
                  className={prevButtonClasses}
                  onClick={handlePrevMonth}
                  disabled={!canGoPrev()}
                >
                  &lt;
                </button>
                <button
                  className={nextButtonClasses}
                  onClick={handleNextMonth}
                  disabled={!canGoNext()}
                >
                  &gt;
                </button>
              </div>
              <div className={`text-white ${monthTitleSize} font-normal font-english pr-6`}>
                {firstMonth.title}
              </div>
            </div>
            {/* 星期字母行 */}
            <div className="grid grid-cols-7 w-full">
              {firstMonth.weekdayCells}
            </div>
            {/* 日期數字行 */}
            <div className={`grid grid-cols-7 w-full`} style={{ gridTemplateRows: `repeat(${displayRows}, 1fr)` }}>
              {firstCells}
            </div>
          </div>

          {/* 右側月份 */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className={`flex justify-between items-center ${calendarPadding}`}>
              <div className="flex items-center gap-4">
                {/* 隱藏的按鈕占位符以保持高度一致 */}
                <button
                  className={prevButtonClasses}
                  style={{ visibility: 'hidden' }}
                  disabled
                >
                  &lt;
                </button>
                <button
                  className={nextButtonClasses}
                  style={{ visibility: 'hidden' }}
                  disabled
                >
                  &gt;
                </button>
              </div>
              <div className={`text-white ${monthTitleSize} font-normal font-english pr-6`}>
                {secondMonth.title}
              </div>
            </div>
            {/* 星期字母行 */}
            <div className="grid grid-cols-7 w-full">
              {secondMonth.weekdayCells}
            </div>
            {/* 日期數字行 */}
            <div className={`grid grid-cols-7 w-full`} style={{ gridTemplateRows: `repeat(${displayRows}, 1fr)` }}>
              {secondCells}
            </div>
          </div>
        </div>
      </div>
    )
  }

  // 手機版／compact：單月顯示（compact 不補滿 6 行，該月幾行就幾行）
  const monthCalendar = generateMonthCalendar(currentDate)
  const mobileRows = variant === 'compact' ? monthCalendar.rowsNeeded : Math.max(monthCalendar.rowsNeeded, MIN_CALENDAR_ROWS)
  const mobileCells = padToRows(monthCalendar.dateCells, mobileRows, cellCls)

  if (variant === 'compact') {
    const minIdx = monthIndex(minAllowedDate)
    const minYear = minAllowedDate.getFullYear()
    const maxYear = Math.floor(maxMonthIndex / 12)
    const arrowCls = `text-white text-md select-none ${BTN}`
    const yearPrevOk = !!picker && picker.year > minYear
    const yearNextOk = !!picker && picker.year < maxYear
    return (
      <div className="w-full">
        {/* 同前台桌機版：箭頭靠左、標題靠右；選年月時箭頭換年、標題顯示年份 */}
        <div className="flex justify-between items-center mb-3">
          <div className="flex items-center gap-4">
            <button
              className={arrowCls}
              onClick={() => picker ? yearPrevOk && setPicker({ year: picker.year - 1 }) : handlePrevMonth()}
              disabled={picker ? !yearPrevOk : !canGoPrev()}
              aria-label={picker ? '上一年' : '上個月'}
            >
              &lt;
            </button>
            <button
              className={arrowCls}
              onClick={() => picker ? yearNextOk && setPicker({ year: picker.year + 1 }) : handleNextMonth()}
              disabled={picker ? !yearNextOk : !canGoNext()}
              aria-label={picker ? '下一年' : '下個月'}
            >
              &gt;
            </button>
          </div>
          <button
            onClick={() => setPicker(picker ? null : { year: currentDate.getFullYear() })}
            aria-expanded={!!picker}
            className={`text-white text-sm font-english ${BTN}`}
          >
            {picker ? picker.year : monthCalendar.title}
          </button>
        </div>
        {picker ? (
          <div className="grid grid-cols-3 gap-1">
            {MONTH_NAMES_ZH.map((zh, m) => {
              const idx = picker.year * 12 + m
              const ok = idx >= minIdx && idx <= maxMonthIndex
              const current = idx === monthIndex(currentDate)
              return (
                <button
                  key={m}
                  disabled={!ok}
                  onClick={() => { setCurrentDate(new Date(picker.year, m, 1)); setPicker(null) }}
                  className={`h-9 rounded-lg text-xs ${current ? 'bg-white text-black cursor-pointer' : 'text-white cursor-pointer enabled:hover:bg-gray-mid disabled:cursor-not-allowed disabled:opacity-20'}`}
                >
                  {t(MONTH_NAMES[m], zh)}
                </button>
              )
            })}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-7 gap-1">
              {monthCalendar.weekdayCells}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {mobileCells}
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="w-full">
      <div className="flex justify-between items-center mb-4">
        <button
          className={`w-11 h-11 -ml-3 text-white text-md ${BTN}`}
          onClick={handlePrevMonth}
          disabled={!canGoPrev()}
        >
          &lt;
        </button>
        <div className="text-white text-sm font-english">
          {monthCalendar.title}
        </div>
        <button
          className={`w-11 h-11 -mr-3 text-white text-md ${BTN}`}
          onClick={handleNextMonth}
          disabled={!canGoNext()}
        >
          &gt;
        </button>
      </div>
      {/* 星期字母行 */}
      <div className="grid grid-cols-7 gap-1">
        {monthCalendar.weekdayCells}
      </div>
      {/* 日期數字行 */}
      <div className={`grid grid-cols-7 gap-1`} style={{ gridTemplateRows: `repeat(${mobileRows}, minmax(2.75rem, 1fr))` }}>
        {mobileCells}
      </div>
    </div>
  )
}

export default Calendar
