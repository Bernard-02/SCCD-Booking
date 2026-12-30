/**
 * 教室列表組件
 * 以列表形式顯示教室，類似設備列表。卡片（手機）同設備：加入鈕直接加入，點列的其他地方＝整頁的明細（DetailPage，2026-12-29 Bernard）
 */

import { BTN, TIP, TIP_HIDDEN } from '@/components/common/btn'
import ImageLightbox from '../common/ImageLightbox'
import DetailPage, { useDetailPage } from '../common/DetailPage'
import React, { useRef, useState } from 'react'
import { useDateSelection } from '../../contexts/DateSelectionContext'
import { useCart } from '../../hooks/useCart'
import { useT } from '../../stores/langStore'
import { useStaggerOnce } from '../../hooks/useStaggerOnce'

interface Classroom {
  id: string
  name: string
  enName: string
  price: number
  image: string
}

interface ClassroomListProps {
  classrooms: Classroom[]
  onAdd: (id: string) => void
  occupiedIds?: string[] // 你選的區間整段都被佔（粉，不能加）
  partialIds?: string[] // 只佔幾天（橘，點加入開選段 popup，由 SpacePage 處理）
  onHoldIds?: string[] // 佔著的單押金還沒繳（待繳押金 1；沒繳會自動取消、空出來）
  failed?: boolean
  ready?: boolean // 佔用查完、看得到了（SpacePage 在那之前用 invisible 藏著），進場動畫等它
}

const ClassroomList: React.FC<ClassroomListProps> = ({ classrooms, onAdd, occupiedIds = [], partialIds = [], onHoldIds = [], failed, ready }) => {
  const t = useT()
  // 第一次看到才一列一列浮上來（同設備清單）；切到編號區、現況再回來不重播
  const [staggerCls, staggerEvents] = useStaggerOnce('classroom-list', ready)
  const { getCurrentSpaceDates } = useDateSelection()
  const { cart, isSuspended } = useCart()
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null)

  // 卡片的明細頁；row 留著最後開的那間：加入後被狀態篩選濾掉，滑出去的過程內容才不會先消失
  const detail = useDetailPage()
  const row = useRef<Classroom>()
  row.current = classrooms.find(c => c.id === detail.lastId) ?? row.current

  // 獲取當前模式的日期
  const spaceDates = getCurrentSpaceDates()

  // 檢查是否已選擇日期
  const hasSelectedDates = spaceDates.startDate !== null && spaceDates.endDate !== null

  // 檢查教室是否在購物車中
  const isInCart = (id: string) => cart.some(item => item.id === id && item.category === 'classroom')

  // 處理圖片點擊 - 全螢幕顯示
  const handleImageClick = (e: React.MouseEvent, imageSrc: string) => {
    e.stopPropagation()
    setFullscreenImage(imageSrc)
  }

  // 關閉全螢幕圖片
  const closeFullscreenImage = () => {
    setFullscreenImage(null)
  }

  // 一間要顯示的數字與能不能加：清單的那一列和明細頁共用
  const roomInfo = (id: string) => {
    const inCart = isInCart(id)
    const occupied = occupiedIds.includes(id)
    const partial = !occupied && partialIds.includes(id)
    // 待繳押金只算整段被佔的：部分時段時「可借 1」講的是空著的那幾天，待繳的單佔的是另外幾天，寫 1 會變成總數 1、可借 1、待繳 1（2026-12-18 Bernard）
    const onHold = occupied && onHoldIds.includes(id)
    const isAvailable = !failed && !inCart && !occupied
    return { inCart, occupied, partial, onHold, isAvailable, addable: isAvailable && hasSelectedDates && !isSuspended }
  }
  const addProps = ({ isAvailable }: ReturnType<typeof roomInfo>) => ({
    disabled: !isAvailable || !hasSelectedDates,
    'aria-disabled': isSuspended || undefined // 停權：看起來停用、點了跳提示
  })
  const current = row.current
  const info = current && roomInfo(current.id)

  return (
    // 表格 RWD：同 EquipmentGrid——外層 overflow-x-auto ＋ min-w，視窗不夠寬時橫向捲動
    <div className="w-full h-full flex flex-col pt-[60px] max-lg:pt-0">
      {/* 全螢幕圖片檢視 */}
      {fullscreenImage && <ImageLightbox src={fullscreenImage} alt={t('Classroom image', '教室圖片')} onClose={closeFullscreenImage} />}

      <DetailPage
        detail={detail}
        open={!!current && detail.openId === current.id}
        label={t('Classroom details', '教室明細')}
        terms={[
          [t('Available', '可借'), t('1 means the room is free; 0 means it’s booked or already in your list. Orange means it’s only free on some of your dates — you’ll pick a period when adding.', '1＝借得到，0＝已被預約或已在你的清單裡。橘字＝你選的日期只有部分天數空著，加入清單時再選一段。')],
          [t('On Hold', '待繳押金'), t('Someone booked this room but hasn’t paid the deposit yet. If they don’t pay in time, it opens up again.', '有人預約了這間、但還沒繳押金。對方沒有如期繳就會釋出。')]
        ]}
        item={current && info && {
          image: current.image,
          chip: t('Classroom', '教室'),
          title: t(current.enName, current.name),
          rows: [
            [t('Total Qty', '總數量'), 1],
            [t('Available', '可借'), failed ? '-' : info.isAvailable ? 1 : 0, !info.isAvailable ? 'text-gray-light' : info.partial ? 'text-orange' : ''],
            [t('On Hold', '待繳押金'), failed ? '-' : info.onHold ? 1 : 0]
          ],
          hint: (info.inCart || !hasSelectedDates) && (
            <p className="px-[var(--gutter)] pt-2 text-xs text-gray-light">
              {info.inCart ? t('Already in your list.', '這間已經在清單裡') : t('Go back and choose your dates to add this.', '返回空間頁選好日期，才能加入清單')}
            </p>
          ),
          price: [t('Deposit', '押金'), `NT$ ${current.price.toLocaleString()}`],
          add: { ...addProps(info), onClick: () => onAdd(current.id) },
          addable: info.addable
        }}
      />

      {/* @container 不放在外層：container 會變成 fixed 的定位基準，全螢幕圖片要留在外面。
          容器 < 820 改卡片（card:）；820～880 欄距縮成 16px 才放得下（24px 時表格要 874）（2026-12-18 Bernard） */}
      <div className="@container flex-1 min-h-0 flex flex-col">
      {/* 表頭 - 固定不滾動；卡片模式每格自帶標籤，不顯示 */}
      <div className="grid grid-cols-[6px_80px_1fr_100px_100px_100px_120px_80px] items-center gap-6 @min-[820px]:@max-[880px]:gap-x-4 pb-3 border-b border-gray-mid flex-shrink-0 card:hidden">
        {/* 狀態指示器列 */}
        <div></div>

        {/* 圖片列 */}
        <div className="font-english text-xs text-gray-light"></div>

        {/* 教室名稱列 - 空白（不顯示標簽） */}
        <div className="font-english text-xs text-gray-light"></div>

        {/* 總數量列 */}
        <div className="font-english text-xs text-gray-light text-center">
          {t('Total Qty', '總數量')}
        </div>

        {/* 可借數量列 */}
        <div className="font-english text-xs text-gray-light text-center">
          {t('Available Qty', '可借數量')}
        </div>

        {/* 待繳押金列 */}
        <div className="font-english text-xs text-gray-light text-center flex items-center justify-center gap-1">
          <div>
            {t('On Hold', '待繳押金')}
          </div>
          <div className="relative group flex">
            <span className="material-symbols-outlined text-gray-light cursor-default" style={{ fontSize: '20px' }}>
              info
            </span>
            {/* Tooltip */}
            <div className={`absolute bottom-full left-1/2 -translate-x-1/2 mb-3 px-3 py-2 bg-gray-dark text-white text-xs whitespace-nowrap rounded-xl origin-bottom ${TIP} ${TIP_HIDDEN} pointer-events-none z-50`}>
              {t('Booked, deposit not paid yet', '已送出但未繳押金的教室')}
            </div>
          </div>
        </div>

        {/* 押金列 */}
        <div className="font-english text-xs text-gray-light text-center">
          {t('Deposit', '押金')}
        </div>

        {/* 操作列 - 空白（不顯示標簽） */}
        <div className="font-english text-xs text-gray-light text-center"></div>
      </div>

      {classrooms.length > 0 ? (
        // 教室列表 - 可滾動
        <div className={`flex-1 overflow-y-auto ${staggerCls}`} {...staggerEvents}>
          {classrooms.map(classroom => {
            const info = roomInfo(classroom.id)
            const { inCart, occupied, partial, onHold, isAvailable, addable } = info
            const statusColor = failed ? 'var(--color-gray-mid)' : inCart || occupied ? 'var(--color-pink)' : partial ? 'var(--color-orange)' : 'var(--color-green)'
            return (
              <div
                key={classroom.id}
                className="relative grid grid-cols-[6px_80px_1fr_100px_100px_100px_120px_80px] gap-6 @min-[820px]:@max-[880px]:gap-x-4 card:grid-cols-[6px_64px_1fr_44px] card:gap-x-3 card:gap-y-1.5 py-3 card:py-4 border-b border-gray-mid last:border-b-0 items-center"
              >
                {/* 卡片：點整列（加入鈕以外）看明細 */}
                <button
                  type="button"
                  onClick={e => detail.open(classroom.id, e.currentTarget)}
                  aria-haspopup="dialog"
                  aria-label={t(`${classroom.enName}: view details`, `${classroom.name}：查看明細`)}
                  className="hidden card:block absolute inset-0 cursor-pointer hover:bg-white/10 active:bg-white/10 -outline-offset-2"
                />
                {/* 狀態指示器 - 獨立的 grid 列 */}
                <div
                  className="h-full w-full card:row-span-2"
                  style={{
                    backgroundColor: statusColor
                  }}
                />

                {/* 教室圖片 */}
                <div
                  className="w-[80px] h-[80px] card:w-16 card:h-16 card:row-span-2 card:pointer-events-none flex-shrink-0 cursor-pointer overflow-hidden rounded-lg"
                  onClick={(e) => handleImageClick(e, classroom.image)}
                >
                  <img
                    src={classroom.image}
                    alt={classroom.name}
                    className="w-full h-full object-cover transition-transform duration-300 hover:scale-110"
                  />
                </div>

                {/* 教室名稱 */}
                <div className={`text-sm card:self-end ${!isAvailable ? 'text-gray-mid' : 'text-white'}`}>
                  {t(classroom.enName, classroom.name)}
                </div>

                {/* 數字欄：表格時 contents＝各佔一格；卡片時併一列（總數量收掉） */}
                <div className="contents card:flex card:flex-wrap card:items-baseline card:gap-x-3 card:gap-y-1 card:col-start-3 card:row-start-2 card:self-start">
                {/* 總數量 - 教室固定為 1 */}
                <div className={`font-english text-sm text-center card:hidden ${
                  !isAvailable ? 'text-gray-mid' : 'text-white'
                }`}>
                  1
                </div>

                {/* 可借數量 - 在購物車中或整段被佔為 0，否則為 1（部分時段橘字） */}
                <div className={`font-english text-sm text-center card:flex card:items-baseline card:gap-1 card:text-xs ${
                  !isAvailable ? 'text-gray-mid' : partial ? 'text-orange' : 'text-white'
                }`}>
                  <div className="hidden card:block text-2xs text-gray-light">{t('Available', '可借')}</div>
                  {failed ? '-' : isAvailable ? 1 : 0}
                </div>

                {/* 待繳押金：整段佔著這間的單押金還沒繳＝1（卡片模式收掉）；有的話白字，整列變灰也看得出來（2026-12-18 Bernard；橘色是部分時段） */}
                <div className={`font-english text-sm text-center card:hidden ${
                  isAvailable || onHold ? 'text-white' : 'text-gray-mid'
                }`}>
                  {failed ? '-' : onHold ? 1 : 0}
                </div>

                {/* 押金 */}
                <div className={`font-english text-sm text-center card:order-first card:flex card:items-baseline card:gap-1 card:text-xs ${
                  !isAvailable ? 'text-gray-mid' : 'text-white'
                }`}>
                  <div className="hidden card:block text-2xs text-gray-light">{t('Deposit', '押金')}</div>
                  NT$ {classroom.price.toLocaleString()}
                </div>
                </div>

                {/* 加入清單：白底圓角購物車 icon；不可加時 50% 透明 */}
                <div className="flex justify-center card:relative card:col-start-4 card:row-start-1 card:row-span-2 card:justify-end">
                  <button
                    onClick={() => onAdd(classroom.id)}
                    {...addProps(info)}
                    aria-label={t('Add', '加入清單')}
                    className={`w-9 h-9 card:w-11 card:h-11 rounded-lg flex items-center justify-center ${
                      addable
                        ? `bg-white text-black ${BTN}`
                        : 'bg-white text-black opacity-20 cursor-not-allowed'
                    }`}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>add_shopping_cart</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          <p className="text-gray-light text-sm">{t('No Classroom Found', '找不到符合條件的教室')}</p>
        </div>
      )}
      </div>
    </div>
  )
}

export default ClassroomList
