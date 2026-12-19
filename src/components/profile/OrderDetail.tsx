/**
 * OrderDetail 組件
 * Profile 訂單 accordion 展開內容（取代原本的 /order 詳情頁）：
 * 左＝摘要列沒有的資訊（送單／最後修改時間、使用原因），右＝品項（設備／空間分組，編號區按區域合併）。
 * 只在展開時渲染，配色以白底為準。
 * 訂單型別與日期格式化也放這裡，ProfilePage／OrderReceipt 共用。
 */

import React, { useState } from 'react'
import { BTN, CHIP } from '@/components/common/btn'
import Collapse from '../common/Collapse'
import { AREA_INLINE, formatDate, getBlockArea, getBlockImage, sortBlockIds } from '../cart/cartHelpers'
import { useAreaName } from '../../services/contentService'
import { useT } from '../../stores/langStore'
import { useBundles, useItemImages, useItemName } from '../../services/equipmentService'
import { useSpaceBlocks } from '../../services/spaceService'
import { splitIntoSets } from '../../utils/bundleUtils'
import { daysLabel } from '../../utils/timeUtils'

interface ReceiptItem {
  id: string
  name: string
  category: 'equipment' | 'space-block' | 'classroom'
  quantity: number
  deposit: number
  image: string
  bookingType?: 'little' | 'mass-personal' | 'mass-group'
  changedAt?: string | null  // 送單後改過（修改訂單）
  pickupPending?: boolean    // 取件後新增、尚未點交
  days?: string[] | null     // 分時段的設備（雷切機）只借這幾天；沒有＝整段
}

export type OrderStatus = 'pending' | 'in-progress' | 'returned' | 'overdue' | 'canceled'

export interface Receipt {
  borrowerName: string
  rentalDates: string[]
  rentalNumber: string
  totalDeposit: number
  items: ReceiptItem[]
  createdAt: string
  status?: OrderStatus
  hasExtended?: boolean
  reason?: string | null
  // 大量設備預選時段（mass-pickup.sql）；depositPaidAt 有值且仍 pending＝已繳押金待取件
  depositPaidAt?: string | null
  depositDate?: string | null
  depositSlot?: string | null
  pickupSlot?: string | null
  pickupDate?: string | null     // 公休改過的取件日；沒有＝起租日
  itemsUpdatedAt?: string | null // 學生最後一次改品項（收據印出，對照紙本新舊）
  asTeacher?: boolean            // 老師名義：押金 0
  teacher?: string | null
  refunded?: number | null       // 已退押金
  penaltyTotal?: number | null   // 學會結算時填的罰款
  penaltyOwed?: number           // 押金抵完還要繳的；繳清前不能再預約
  extendRequest?: { days: number; all: boolean } | null // 已送出、等學會確認的延期申請
}

export const formatDateRange = (dates: string[]) => {
  if (dates.length === 0) return ''
  const sorted = [...dates].sort()
  return `${formatDate(sorted[0])} - ${formatDate(sorted[sorted.length - 1])}`
}

/** 送單／最後修改時間：日期＋24 小時制時間 */
export const formatOrderTime = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${formatDate(iso)} ${d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })}`
}

// 手機：名稱獨佔第一列，數量與金額排第二列。
// 金額靠右、最後一列不留下距：內容貼齊卡片的右、下 padding（2026-12-01 Bernard：原本金額欄靠左右邊空一截、最後一列 py-3 下面多一截）
const ROW = 'grid grid-cols-[56px_1fr_60px_100px] gap-4 max-md:grid-cols-[56px_1fr_auto] max-md:gap-y-1 max-md:[&>:first-child]:row-span-2 max-md:[&>:nth-child(2)]:col-span-2 max-md:[&>:nth-child(3)]:text-left [&>:nth-child(4)]:text-right py-3 first:pt-0 last:pb-0 border-b border-gray-light last:border-b-0 items-center text-sm'

// 設備裡「單件」「組合」兩組的小標（兩種都有才標）
const SUB_LABEL = 'pb-3 text-xs text-gray-light'

const Thumb: React.FC<{ src: string; alt: string }> = ({ src, alt }) => (
  <div className="w-14 h-14 overflow-hidden rounded-lg">
    <img src={src} alt={alt} className="w-full h-full object-cover" />
  </div>
)

// 分組標題列：名稱＋總數＋總押金（押金上限 5,000）。下距 12px＝品項列的上下距、「單件／組合」小標的下距（2026-12-15 Bernard：原本 8px 太擠）
const GroupHeader: React.FC<{ label: string; count: number; deposit: number }> = ({ label, count, deposit }) => (
  <div className="grid grid-cols-[1fr_60px_100px] max-md:grid-cols-[1fr_auto_auto] gap-4 pb-3 text-sm">
    <span>{label}</span>
    <span className="text-center font-english">{count}</span>
    <span className="font-english text-right">NT$ {Math.min(deposit, 5000).toLocaleString()}</span>
  </div>
)

// itemsOnly＝只畫右邊的品項（清單頁送出前的確認視窗：還沒送出，沒有送單時間這些）；
// 分組標題列（設備／件數／押金）不畫，卡片的標題列已經有
const OrderDetail: React.FC<{ receipt: Receipt; itemsOnly?: boolean }> = ({ receipt, itemsOnly }) => {
  const t = useT()
  const itemName = useItemName()
  const areaName = useAreaName()
  const images = useItemImages() // 編號區格子優先用後台上傳的圖（第一格），沒有退回區域示意圖
  const spaceBlocks = useSpaceBlocks()
  const equipment = receipt.items.filter(i => i.category === 'equipment')
  const equipmentSets = splitIntoSets(equipment, useBundles())
  const classrooms = receipt.items.filter(i => i.category === 'classroom')
  const blocksByArea: Record<string, ReceiptItem[]> = {}
  receipt.items
    .filter(i => i.category === 'space-block')
    .forEach(i => { (blocksByArea[getBlockArea(i.id)] ??= []).push(i) })
  const spaceCount = classrooms.length + Object.values(blocksByArea).flat().length
  // 編號區格子多、收起來的那幾區，點開的（預設收著）
  const [openAreas, setOpenAreas] = useState<Set<string>>(new Set())
  const toggleArea = (area: string) => setOpenAreas(s => {
    const next = new Set(s)
    if (!next.delete(area)) next.add(area)
    return next
  })

  // 日期、押金、借用者（本人）、預約時段在摘要列已看得到，這裡只放摘要沒有的
  // 第三欄＝值的字型：時間用英文字距、使用原因是中文
  const info: [string, string, string][] = [
    [t('Order Time', '送單時間'), formatOrderTime(receipt.createdAt), 'font-english'],
    ...(receipt.itemsUpdatedAt ? [[t('Updated', '最後修改'), formatOrderTime(receipt.itemsUpdatedAt), 'font-english'] as [string, string, string]] : []),
    ...(receipt.reason ? [[t('Reason', '使用原因'), receipt.reason, 'font-chinese'] as [string, string, string]] : []),
    ...(receipt.asTeacher ? [[t('Teacher', '老師名義'), receipt.teacher ?? '', 'font-chinese'] as [string, string, string]] : []),
    ...(receipt.penaltyTotal ? [[t('Fine', '罰款'), `NT$ ${receipt.penaltyTotal.toLocaleString()}`, 'font-english'] as [string, string, string]] : []),
    ...(receipt.refunded != null ? [[t('Refunded', '已退押金'), `NT$ ${receipt.refunded.toLocaleString()}`, 'font-english'] as [string, string, string]] : []),
    ...(receipt.penaltyOwed ? [[t('Fine Due', '待繳罰款'), `NT$ ${receipt.penaltyOwed.toLocaleString()}`, 'font-english text-error'] as [string, string, string]] : [])
  ]

  // 右：品項
  const items = (
      <div className="space-y-6">
        {equipment.length > 0 && (
          <div>
            {!itemsOnly && <GroupHeader
              label={t('Equipment', '設備')}
              // 件數同清單頁：一組算 1 件（2026-12-04，原本把零件一個個加起來）
              count={equipmentSets.loose.reduce((s, i) => s + i.quantity, 0) + equipmentSets.sets.reduce((s, x) => s + x.count, 0)}
              // 一張單只有設備或只有空間：直接用 server 記錄的押金（已套用設備組合與 cap）
              deposit={receipt.totalDeposit}
            />}
            {/* 單件在上、組合在下，各自一組（2026-12-04 Bernard）；兩種都有才標小標。湊成的組合一列（押金以組計） */}
            {equipmentSets.loose.length > 0 && (
            <div>
            {equipmentSets.sets.length > 0 && <p className={SUB_LABEL}>{t('Single items', '單件')}</p>}
            {equipmentSets.loose.map((item, idx) => (
              <div key={`${item.id}-${idx}`} className={ROW}>
                <Thumb src={item.image} alt={item.name} />
                <div>
                  {itemName(item.id, item.name)}
                  {/* 修改訂單（情境 3）：取件後新增待點交／送單後改過 */}
                  {item.pickupPending
                    ? <span className={`${CHIP} ml-2 bg-yellow text-black`}>{t('To pick up', '待點交')}</span>
                    : item.changedAt && <span className="text-2xs ml-2 opacity-50">{t('Changed', '已更動')}</span>}
                  {item.days && <div className="text-2xs opacity-50 font-english">{daysLabel(item.days, t(', ', '、'))}</div>}
                </div>
                <div className="text-center font-english">{item.quantity}</div>
                <div className="font-english">NT$ {(item.deposit * item.quantity).toLocaleString()}</div>
              </div>
            ))}
            </div>
            )}
            {equipmentSets.sets.length > 0 && (
            <div className={equipmentSets.loose.length > 0 ? 'mt-6' : ''}>
            {equipmentSets.loose.length > 0 && <p className={SUB_LABEL}>{t('Sets', '組合')}</p>}
            {equipmentSets.sets.map(({ bundle, count }) => {
              const first = equipment.find(i => i.id === bundle.items[0]?.equipmentId)
              return (
                <div key={bundle.id} className={ROW}>
                  <Thumb src={first?.image ?? ''} alt={bundle.name} />
                  <div>
                    {itemName(bundle.id, bundle.name)}
                    {/* 零件；分時段的設備（雷切機午班＋晚班）各自標借的那幾天 */}
                    <div className="text-2xs opacity-50">
                      {bundle.items.map(c => {
                        const part = equipment.find(i => i.id === c.equipmentId)
                        return `${itemName(c.equipmentId, part?.name ?? '')} ×${c.quantity * count}${part?.days ? `（${daysLabel(part.days, t(', ', '、'))}）` : ''}`
                      }).join('、')}
                    </div>
                  </div>
                  <div className="text-center"><span className="font-english">{count}</span> {t('set', '組')}</div>
                  <div className="font-english">NT$ {(bundle.deposit * count).toLocaleString()}</div>
                </div>
              )
            })}
            </div>
            )}
          </div>
        )}

        {spaceCount > 0 && (
          <div>
            {!itemsOnly && <GroupHeader
              label={t('Space', '空間')}
              count={spaceCount}
              deposit={receipt.items.filter(i => i.category !== 'equipment').reduce((s, i) => s + i.deposit, 0)}
            />}
            {/* 品項另包一層（同設備）：ROW 的 first:pt-0 才吃得到，表頭到第一列的距離跟設備一樣（2026-12-15 Bernard：原本多 12px） */}
            <div>
            {Object.entries(blocksByArea).map(([area, blocks]) => {
              const blockIds = sortBlockIds(blocks.map(b => b.id))
              // 整區都借（這區開放的格子全在單裡）＝寫「全部」；超過 AREA_INLINE 格寫「中庭（48 格）」＋chevron，點了在名稱下面展開是哪幾格
              // （2026-12-18 Bernard，同清單 CartList；原本最多 3 行、其餘在格子裡捲）；格子少照舊直接列
              const areaIds = Object.keys(spaceBlocks).filter(id => getBlockArea(id) === area)
              const whole = areaIds.length > 0 && areaIds.every(id => blockIds.includes(id))
              const fold = !whole && blockIds.length > AREA_INLINE
              return (
                <div key={area} className={ROW}>
                  <Thumb src={images[blocks[0].id] || getBlockImage(blocks[0].id)} alt={areaName(area)} />
                  {fold ? (
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleArea(area)}
                        aria-expanded={openAreas.has(area)}
                        className={`flex items-center gap-1 text-left ${BTN}`}
                      >
                        {areaName(area)}{t(' (', '（')}<span className="font-english">{blockIds.length}</span>{t(' blocks)', ' 格）')}
                        <span className={`material-symbols-outlined transition-transform duration-300 ${openAreas.has(area) ? 'rotate-180' : ''}`} style={{ fontSize: '20px' }} aria-hidden="true">expand_more</span>
                      </button>
                      {/* 灰的寫法同組合的零件（opacity-50：展開的訂單卡是白底） */}
                      <Collapse open={openAreas.has(area)}>
                        <p className="pt-1 text-2xs opacity-50 font-english">{blockIds.join(t(', ', '、'))}</p>
                      </Collapse>
                    </div>
                  ) : (
                    <div>
                      {areaName(area)}{t(' (', '（')}
                      {whole ? t('All', '全部') : <span className="font-english">{blockIds.join(t(', ', '、'))}</span>}
                      {t(')', '）')}
                    </div>
                  )}
                  <div className="text-center font-english">{blocks.length}</div>
                  <div className="font-english">NT$ {blocks.reduce((s, b) => s + b.deposit, 0).toLocaleString()}</div>
                </div>
              )
            })}
            {classrooms.map((item, idx) => (
              <div key={`${item.id}-${idx}`} className={ROW}>
                <Thumb src={item.image} alt={item.name} />
                <div>{itemName(item.id, item.name)}</div>
                <div className="text-center font-english">1</div>
                <div className="font-english">NT$ {item.deposit.toLocaleString()}</div>
              </div>
            ))}
            </div>
          </div>
        )}
      </div>
  )
  if (itemsOnly) return items

  return (
    <div className="grid grid-cols-[2fr_3fr] gap-12 max-lg:grid-cols-1 max-lg:gap-6">
      {/* 左：借用資訊 */}
      <dl className="space-y-4 text-sm">
        {info.map(([label, value, cls]) => (
          <div key={label} className="grid grid-cols-[100px_1fr] gap-4">
            <dt className="text-xs opacity-50">{label}</dt>
            <dd className={cls}>{value}</dd>
          </div>
        ))}
      </dl>
      {/* 整頁一起捲（2026-12-04 試過只讓右邊清單在卡片裡捲，筆電上小量單也要捲、捲動區套捲動區，改回來） */}
      {items}
    </div>
  )
}

export default OrderDetail
