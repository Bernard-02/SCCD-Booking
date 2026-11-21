/**
 * 設備租借頁面 - React 新版
 * 對應原本的 equipment.html
 */

import { BTN, BTN_INVERT, BTN_TOOL } from '@/components/common/btn'
import React, { useState, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import Header from '../components/layouts/Header'
import Collapse from '../components/common/Collapse'
import { SearchBox } from '../components/admin/adminUi'
import BackButton from '../components/common/BackButton'
import { navItemCls } from '../components/common/navItem'
import Footer from '../components/layouts/Footer'
import EquipmentGrid from '../components/equipment/EquipmentGrid'
import EquipmentStatus from '../components/equipment/EquipmentStatus'
import DatePickerBar from '../components/DatePickerBar'
import { EQUIPMENT_CATEGORIES } from '../types/equipment'
import type { BookingType } from '../types/equipment'
import { useDateSelection } from '../contexts/DateSelectionContext'
import { useT } from '../stores/langStore'

const EquipmentPage: React.FC = () => {
  const t = useT()
  const location = useLocation()
  const { setEquipmentDates } = useDateSelection()

  // 初始化：如果 URL 有帶日期參數，則預先填入 (僅執行一次)
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search)
    const startDateStr = searchParams.get('startDate')
    const endDateStr = searchParams.get('endDate')
    const bookingTypeStr = searchParams.get('bookingType')

    if (startDateStr && endDateStr) {
      // 'YYYY-MM-DD' 會被當 UTC 解析（台灣早上 8 點），歸零成本地午夜
      const start = new Date(startDateStr)
      const end = new Date(endDateStr)
      start.setHours(0, 0, 0, 0)
      end.setHours(0, 0, 0, 0)
      if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
        setEquipmentDates(start, end, (bookingTypeStr as BookingType) || 'little')
      }
    }
  }, []) // 空依賴陣列確保只在組件掛載時執行一次

  const [selectedCategory, setSelectedCategory] = useState<string>('全部')
  const [statusFilters, setStatusFilters] = useState<Set<'available' | 'unavailable' | 'partial'>>(
    new Set(['available', 'unavailable', 'partial'])
  )

  // 狀態篩選多選：全亮時點第一下只留那個，之後點其他的累加、點已選中的取消；全取消則恢復顯示全部
  const toggleStatusFilter = (status: 'available' | 'unavailable' | 'partial') => {
    setStatusFilters(prev => {
      const all: ('available' | 'unavailable' | 'partial')[] = ['available', 'unavailable', 'partial']
      if (prev.size === all.length) return new Set([status])
      const next = new Set(prev)
      if (next.has(status)) next.delete(status)
      else next.add(status)
      return next.size === 0 ? new Set(all) : next
    })
  }

  const [legendOpen, setLegendOpen] = useState(false) // lg 以下才有作用

  // 檢視切換（2026-11-14）：清單＝原本的型錄（選數量、加入清單）；現況＝設備 × 日期，一眼看每天還能借幾個（EquipmentStatus）
  const [view, setView] = useState<'list' | 'status'>('list')
  const VIEWS = [['list', 'view_list', 'List', '清單'], ['status', 'calendar_view_week', 'Availability', '現況']] as const
  // 桌機：兩顆併成一組，選中白底黑字、沒選中的 hover 也是白底黑字
  const viewToggle = (
    <div className="flex gap-1" role="group" aria-label={t('View', '檢視方式')}>
      {VIEWS.map(([key, icon, en, zh]) => (
        <button
          key={key}
          type="button"
          onClick={() => setView(key)}
          aria-pressed={view === key}
          className={`${BTN_TOOL} ${view === key ? '!bg-white !text-black cursor-pointer' : BTN_INVERT}`}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{icon}</span>
          {t(en, zh)}
        </button>
      ))}
    </div>
  )
  // lg 以下只放一顆：顯示的是「點了會換過去」的那個檢視
  const [otherView, otherIcon, otherEn, otherZh] = VIEWS[view === 'list' ? 1 : 0]

  // 搜尋名稱（lg 以下才有搜尋框；清單、現況都吃）
  const [search, setSearch] = useState('')

  // 分類列表：全部＋固定分類（與後台設備管理共用 EQUIPMENT_CATEGORIES）＋收藏
  const categories = [
    { en: 'All', zh: '全部', icon: 'apps' },
    ...EQUIPMENT_CATEGORIES,
    { en: 'Favorites', zh: '收藏', icon: 'bookmark' }
  ]

  return (
    <div className="bg-black text-white h-dvh flex flex-col overflow-hidden">
      <Header />

      <main className="flex-1 pt-[calc(var(--gutter)+4rem)] max-lg:pt-[calc(var(--gutter)+3rem)] flex flex-col overflow-hidden relative">
        <div className="container flex flex-1 gap-6 overflow-hidden items-stretch pb-6 max-lg:flex-col max-lg:pb-3">
          {/* 左側欄位：20% */}
          {/* lg 以下 overflow-visible：分類那一排要伸進 container 的左右邊距（見下面 nav） */}
          <div className="w-[20%] max-lg:w-full flex-shrink-0 flex flex-col overflow-hidden max-lg:overflow-visible">
            {/* 返回上一頁＋標題在箭頭下方；手機（md 以下）這兩個在 Header，這列是空的 */}
            <div className="flex-shrink-0 max-lg:flex max-lg:items-center max-lg:gap-3">
              <BackButton className="max-md:hidden" />
              <h1 className="text-white text-xl mb-6 max-lg:mb-0 max-lg:text-md max-md:hidden">{t('Equipment', '設備')}</h1>
            </div>

            {/* lg 以下（2026-11-19）：搜尋框＋切換檢視（一顆）＋狀態篩選。桌機沒有這列：切換鈕在右邊清單的右上角、圖例固定在左下 */}
            <div className="lg:hidden flex-shrink-0 flex items-center gap-2 md:mt-3">
              <SearchBox value={search} onChange={setSearch} placeholder={t('Search equipment', '搜尋設備')} className="flex-1 min-w-0" />
              <button
                type="button"
                onClick={() => setView(otherView)}
                aria-label={t(`Switch to ${otherEn}`, `切換到${otherZh}`)}
                title={t(`Switch to ${otherEn}`, `切換到${otherZh}`)}
                className={`${BTN_TOOL} !px-2 ${BTN_INVERT}`}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{otherIcon}</span>
              </button>
              {/* 圖例（狀態篩選）收著，這顆展開；有篩選時標粉點，收著也看得出來。狀態篩選只有清單有 */}
              {view === 'list' && (
              <button
                type="button"
                onClick={() => setLegendOpen(o => !o)}
                aria-expanded={legendOpen}
                aria-label={t('Filter by status', '狀態篩選')}
                title={t('Filter by status', '狀態篩選')}
                className={`relative ${BTN_TOOL} !px-2 ${legendOpen ? '!bg-white !text-black cursor-pointer' : BTN_INVERT}`}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>filter_list</span>
                {!legendOpen && statusFilters.size < 3 && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-pink" />}
              </button>
              )}
            </div>

            {/* 下方區塊：分類 Filter + Legend */}
            <div className="flex-1 flex flex-col overflow-y-auto gap-6 max-lg:mt-6 max-lg:gap-0 max-lg:overflow-visible">
              {/* 分類 Filter - 頂部：膠囊選單（同空間頁／Profile），inline-flex＝各項同寬。
                  lg 以下橫排、左右捲：負邊距伸到螢幕邊（不被 container 的左右邊距切掉），padding 讓第一顆仍對齊內容；
                  點了的那顆捲到畫面中間（桌機直排本來就看得到，不會動） */}
              <nav className="inline-flex flex-col gap-1 flex-shrink-0 self-start max-lg:flex-row max-lg:self-stretch max-lg:overflow-x-auto max-lg:-mx-[var(--gutter)] max-lg:px-[var(--gutter)]">
                {categories.map((category) => (
                  <button
                    key={category.en}
                    onClick={(e) => {
                      setSelectedCategory(category.zh)
                      e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
                    }}
                    className={`${navItemCls(selectedCategory === category.zh)} max-lg:shrink-0 max-lg:whitespace-nowrap`}
                  >
                    <span className="material-symbols-outlined flex-shrink-0" style={{ fontSize: '20px' }}>
                      {category.icon}
                    </span>
                    <span>{t(category.en, category.zh)}</span>
                  </button>
                ))}
              </nav>

              {/* 中間空白區域 - 自動填充 */}
              <div className="flex-1 max-lg:hidden"></div>

              {/* 狀態篩選 Legend - 底部（只有清單有；現況的圖例在它自己上方） */}
              <div className={`flex-shrink-0 ${view === 'list' ? '' : 'hidden'}`}>
                <Collapse open={legendOpen} below="lg">
                <div className="flex flex-col gap-3 max-lg:flex-row max-lg:flex-wrap max-lg:gap-x-4 max-lg:gap-y-1 max-lg:pt-3">
                  <button
                    onClick={() => toggleStatusFilter('available')}
                    className={`flex items-center gap-2 ${BTN}`}
                  >
                    <div className="w-3 h-3 bg-green"></div>
                    <span className={`text-xs ${
                      statusFilters.has('available') ? 'text-white' : 'text-gray-light'
                    }`}>
                      {t('Available', '全時段借用')}
                    </span>
                  </button>

                  <button
                    onClick={() => toggleStatusFilter('unavailable')}
                    className={`flex items-center gap-2 ${BTN}`}
                  >
                    <div className="w-3 h-3 bg-pink"></div>
                    <span className={`text-xs ${
                      statusFilters.has('unavailable') ? 'text-white' : 'text-gray-light'
                    }`}>
                      {t('Unavailable', '不可借用')}
                    </span>
                  </button>

                  <button
                    onClick={() => toggleStatusFilter('partial')}
                    className={`flex items-center gap-2 ${BTN}`}
                  >
                    <div className="w-3 h-3 bg-orange"></div>
                    <span className={`text-xs ${
                      statusFilters.has('partial') ? 'text-white' : 'text-gray-light'
                    }`}>
                      {t('Partially Available', '部分時段借用')}
                    </span>
                  </button>
                </div>
                </Collapse>
              </div>
            </div>
          </div>

          {/* 右側欄位：80% - 可滾動；右上角（清單表頭上方的留白）放清單／現況切換 */}
          <div className="w-[80%] max-lg:w-full min-w-0 flex-1 relative flex flex-col overflow-hidden">
            <div className="absolute top-3 right-0 z-10 max-lg:hidden">{viewToggle}</div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {view === 'list'
                ? <EquipmentGrid selectedCategory={selectedCategory} statusFilters={statusFilters} search={search} />
                : <EquipmentStatus selectedCategory={selectedCategory} search={search} />}
            </div>
          </div>
        </div>

        {/* 時間選擇欄 */}
        <DatePickerBar
          type="equipment"
        />
      </main>

      <Footer />
    </div>
  )
}

export default EquipmentPage
