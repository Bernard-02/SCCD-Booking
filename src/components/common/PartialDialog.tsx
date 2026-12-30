/**
 * 部分時段可借 popup（2026-11-02）：你選的區間裡只有幾天夠（設備看卡片上填的數量、空間看有沒有被佔）。
 * 日期帶用顏色標出可借日期。確認時若要調整既有設備，另外開啟確認視窗。
 * 確認＝這一類（設備／空間）的日期改成那段、清單裡同類品項一起改（同類型限一單，不開第二張）；改日期與加入由呼叫端做。
 * 文字中英兩版（CLAUDE.md）；資料來源 supabase/partial-availability.sql。
 */
import React, { useEffect, useMemo, useState } from 'react'
import ConfirmDialog from './ConfirmDialog'
import EquipmentQuantityChanges, { type EquipmentQuantityChange } from './EquipmentQuantityChanges'
import { BADGE, BTN_INVERT } from './btn'
import { useT } from '../../stores/langStore'
import { contiguousRuns } from '../../utils/timeUtils'

interface PartialDialogProps {
  isOpen: boolean
  title: string
  titleEn?: string
  days: string[] // 區間內每一天 'YYYY-MM-DD'
  okDays: ReadonlySet<string> // 夠的天
  what: 'equipment' | 'space'
  quantity?: number
  unitZh?: string
  confirmLabel?: 'add' | 'select' // 確認鈕：預設設備＝加入清單、空間＝選取；教室也是加入清單
  affectsOthers: boolean // 清單裡已有同類品項，會一起改日期
  getCartShortages?: (startDate: string, endDate: string) => EquipmentQuantityChange[]
  getPeriodError?: (startDate: string, endDate: string) => string | undefined
  confirming?: boolean
  onConfirm: (startDate: string, endDate: string) => void
  onCancel: () => void
}

// 'YYYY-MM-DD' → 'M/D'
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`

const PartialDialog: React.FC<PartialDialogProps> = ({
  isOpen, title, titleEn, days, okDays, what, quantity = 1, unitZh = '件', confirmLabel, affectsOthers,
  getCartShortages, getPeriodError, confirming = false, onConfirm, onCancel
}) => {
  const label = confirmLabel ?? (what === 'equipment' ? 'add' : 'select')
  const t = useT()
  const runs = useMemo(() => contiguousRuns(okDays, days), [okDays, days])
  const [pick, setPick] = useState(0)
  const [reviewPeriod, setReviewPeriod] = useState<[string, string] | null>(null)
  // 滑鼠滑過的那段（2026-12-15 Bernard）：日期帶上只亮那段（選中的那段也退回 50%），移開才回到選中的那段
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => { if (isOpen) { setPick(0); setHover(null); setReviewPeriod(null) } }, [isOpen])
  const seg = runs[pick] ?? runs[0]
  if (!seg || days.length === 0) return null
  const isEquipment = what === 'equipment'
  const changesEquipmentCart = isEquipment && affectsOthers
  const shortages = reviewPeriod ? getCartShortages?.(...reviewPeriod) ?? [] : []
  const periodError = getPeriodError?.(...(reviewPeriod ?? seg))
  const formatPeriod = ([start, end]: [string, string]) => `${md(start)} – ${md(end)}`

  const span = `${md(days[0])} – ${md(days[days.length - 1])}`
  const lit = (hover !== null && runs[hover]) || seg
  const inSeg = (d: string) => d >= lit[0] && d <= lit[1]
  const lenOf = (r: [string, string]) => days.indexOf(r[1]) - days.indexOf(r[0]) + 1
  const othersZh = affectsOthers ? '，清單裡其他同類品項也會一起改期' : ''
  const othersEn = affectsOthers ? ', along with the other items of the same type in your list' : ''
  return (
    <>
    <ConfirmDialog
      isOpen={isOpen && !reviewPeriod}
      title={title}
      titleEn={titleEn}
      sheet
      message={isEquipment
        ? `你選的 ${span} 裡，綠色的天數夠 ${quantity} ${unitZh}，粉紅的不夠。選一段加入，設備的日期會改成那段${othersZh}。`
        : `你選的 ${span} 裡，綠色的天數沒人借，粉紅的已被借走。選一段，空間的日期會改成那段${othersZh}。`}
      messageEn={isEquipment
        ? `Within ${span}, green days have ${quantity} available and pink days don’t. Pick a period — your equipment dates will change to it${othersEn}.`
        : `Within ${span}, green days are free and pink days are taken. Pick a period — your space dates will change to it${othersEn}.`}
      confirmText={confirming ? 'Checking…' : changesEquipmentCart ? 'Change dates and add' : label === 'add' ? 'Add' : 'Select'}
      confirmTextZh={confirming ? '檢查庫存中…' : changesEquipmentCart ? '變更日期並加入' : label === 'add' ? '加入清單' : '選取'}
      confirmDisabled={confirming || !!periodError}
      onConfirm={() => {
        if (isEquipment && getCartShortages?.(...seg).length) setReviewPeriod(seg)
        else onConfirm(...seg)
      }}
      onCancel={onCancel}
    >
      {/* 日期帶（示意，不能點）：一天一個小圓角矩形、一排 10 天超過就換行，綠＝夠、粉＝不夠、亮綠＝目前選的段＋滑鼠滑過的段 */}
      <div className="mt-4">
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(days.length, 10)}, minmax(0, 1fr))` }} aria-hidden="true">
          {days.map(d => (
            <div key={d} className={`h-3 rounded ${okDays.has(d) ? (inSeg(d) ? 'bg-green' : 'bg-green/50') : 'bg-pink'}`} />
          ))}
        </div>
        <div className="mt-1 flex justify-between font-english text-2xs text-gray-light">
          <span>{md(days[0])}</span>
          <span>{md(days[days.length - 1])}</span>
        </div>
      </div>
      {/* 可借的連續段，依日期順序、預設第一段：同後台工具列分頁（灰底、選中白底）＋天數徽章 */}
      <p className="mt-4 text-xs text-gray-light">{t('Available periods', '可借的時段')}</p>
      <div className="mt-2 flex flex-wrap gap-2 max-md:grid max-md:grid-cols-2">
        {runs.map((r, i) => (
          <button
            key={r[0]}
            type="button"
            disabled={confirming}
            onClick={() => setPick(i)}
            onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(i) }}
            onPointerLeave={() => setHover(null)}
            className={`group h-9 pl-3 pr-2 rounded-lg text-xs inline-flex items-center gap-2 max-md:h-11 max-md:min-w-0 max-md:justify-between max-md:pl-2 max-md:gap-1 ${i === pick ? 'bg-white text-black cursor-pointer' : `bg-gray-dark text-white ${BTN_INVERT}`}`}
            aria-pressed={i === pick}
            aria-label={`${formatPeriod(r)}，${lenOf(r)} ${t('days', '天')}`}
          >
            <span className="font-english">{formatPeriod(r)}</span>
            <span className={`${BADGE} ${i === pick ? 'bg-gray-light' : 'bg-gray-mid group-hover:bg-gray-light'}`}>
              {lenOf(r)}
            </span>
          </button>
        ))}
      </div>
      {periodError && <p role="status" className="mt-3 text-xs text-orange">{periodError}</p>}
    </ConfirmDialog>
    {reviewPeriod && (
      <ConfirmDialog
        isOpen={isOpen}
        title="確認清單變更"
        titleEn="Confirm changes to your list"
        sheet
        message={`改為 ${formatPeriod(reviewPeriod)} 並加入後，清單會依庫存調整。`}
        messageEn={`Changing to ${formatPeriod(reviewPeriod)} and adding this item will update your list based on availability.`}
        confirmText={confirming ? 'Checking…' : 'Confirm and add'}
        confirmTextZh={confirming ? '檢查庫存中…' : '確認變更並加入'}
        cancelText="Back"
        cancelTextZh="返回選時段"
        confirmDisabled={confirming || !!periodError || !runs.some(run => reviewPeriod[0] >= run[0] && reviewPeriod[1] <= run[1])}
        onConfirm={() => onConfirm(...reviewPeriod)}
        onCancel={() => { if (!confirming) setReviewPeriod(null) }}
      >
        <EquipmentQuantityChanges items={shortages} />
        {periodError && <p role="status" className="mt-3 text-xs text-orange">{periodError}</p>}
      </ConfirmDialog>
    )}
    </>
  )
}

export default PartialDialog
