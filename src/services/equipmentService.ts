/**
 * 設備資料來源：Supabase public.equipment
 * 取代舊的靜態 src/data/equipment-data.json。
 * 模組層快取：所有 hook 共用，重新查詢庫存時同步更新後台設備數量。
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import type { CartItem, Equipment, EquipmentData } from '../types/equipment'
import { shiftPairBundles, type Bundle } from '../utils/bundleUtils'
import { useT } from '../stores/langStore'
import { AREA_IMAGE_MAP, FALLBACK_BLOCK_IMAGE, reservedFor } from '../components/cart/cartHelpers'

interface EquipmentRow {
  id: string
  name: string
  en_name: string | null
  category: string
  sub_category: string | null
  location: string | null
  original_quantity: number
  stock_quantity: number
  deposit: number
  image_url: string | null
  is_active: boolean
}

/** 圖片路徑補前導斜線：seed 存相對路徑 'Images/…'，在 /admin/* 等子路由底下會解析錯；未上傳圖片用預設圖 */
export const imageSrc = (url: string | null | undefined, fallback = '/Images/Extension Cord.webp'): string => {
  if (!url) return fallback
  return url.startsWith('/') || url.startsWith('http') ? url : `/${url}`
}

/**
 * 設備＋教室＋編號區格子的最新圖片（id → src），**不分開放／下架**：購物車快照、Profile／訂單頁的舊單一律顯示後台目前的圖。
 * 模組層快取（同其他前台資料：後台換圖後學生重整生效）；讀取失敗回空表、不快取，各處退回原本的圖。
 * 沒上傳過的：教室＝/Images/{id}.webp、編號區格子＝該區示意圖（AREA_IMAGE_MAP）。
 */
let imagesPromise: Promise<Record<string, string>> | null = null
export const loadItemImages = (): Promise<Record<string, string>> => {
  if (!imagesPromise) {
    imagesPromise = Promise.all([
      supabase.from('equipment').select('id, image_url'),
      supabase.from('space').select('id, area, image_url')
    ]).then(([e, s]) => {
      if (e.error || s.error) throw e.error ?? s.error
      return Object.fromEntries([
        ...(e.data ?? []).map(r => [r.id, imageSrc(r.image_url)]),
        ...(s.data ?? []).map(r => [
          r.id,
          imageSrc(r.image_url, r.area === 'classroom' ? `/Images/${r.id}.webp` : AREA_IMAGE_MAP[r.area] ?? FALLBACK_BLOCK_IMAGE)
        ])
      ])
    }).catch(err => {
      console.error('載入圖片失敗:', err)
      imagesPromise = null
      return {}
    })
  }
  return imagesPromise
}

/** loadItemImages 的 hook 版（載入完成前為空物件） */
export const useItemImages = (): Record<string, string> => {
  const [images, setImages] = useState<Record<string, string>>({})
  useEffect(() => {
    let mounted = true
    void loadItemImages().then(m => { if (mounted) setImages(m) })
    return () => { mounted = false }
  }, [])
  return images
}

/**
 * 設備、組合、教室的英文名稱（後台可改，supabase/item-en-names.sql）：id → en_name，不分上下架，舊單也查得到。
 * 訂單與購物車存的是中文名快照，所以顯示時用 id 查，改名後全站跟著變。模組層快取同圖片。
 */
let namesPromise: Promise<Record<string, string>> | null = null
const loadItemNames = () => (namesPromise ??= Promise.all([
  supabase.from('equipment').select('id, en_name'),
  supabase.from('equipment_bundles').select('id, en_name'),
  supabase.from('space').select('id, en_name')
]).then(([e, b, s]) => Object.fromEntries(
  [...(e.data ?? []), ...(b.data ?? []), ...(s.data ?? [])].filter(r => r.en_name).map(r => [r.id, r.en_name as string])
)))

/** 依目前語言顯示品項名稱：EN 模式用英文名，沒填退回中文（EN 模式看到中文＝提醒要補） */
export const useItemName = (): ((id: string, zh: string) => string) => {
  const t = useT()
  const [names, setNames] = useState<Record<string, string>>({})
  useEffect(() => {
    let mounted = true
    void loadItemNames().then(m => { if (mounted) setNames(m) })
    return () => { mounted = false }
  }, [])
  return (id, zh) => t(names[id] || zh, zh)
}

/**
 * 設備組合（後台「設備管理 › 組合」，supabase/equipment-bundles.sql），依建立順序（＝湊組優先序）。
 * 模組層快取同圖片；讀取失敗（例：SQL 尚未執行）回空陣列＝沒有組合，照單件計。
 * 後面接上分時段設備（雷切機午班＋晚班）內建的組合（bundleUtils.shiftPairBundles；設備不分上下架，舊單也湊得起來），
 * 後台已經有剛好同一對的組合就不重複加。
 */
let bundlesPromise: Promise<Bundle[]> | null = null
const loadBundles = (): Promise<Bundle[]> => {
  if (!bundlesPromise) {
    bundlesPromise = Promise.all([
      supabase
        .from('equipment_bundles')
        // select('*')：image_url 欄位的 SQL（bundle-images.sql）沒執行時也不會整個讀取失敗（同 adminService.listBundlesAdmin）
        .select('*, equipment_bundle_items(equipment_id, quantity)')
        .order('created_at'),
      supabase.from('equipment').select('id, name, deposit')
    ]).then(([{ data, error }, equipment]) => {
      if (error) throw error
      const bundles: Bundle[] = (data ?? []).map(b => ({
        id: b.id,
        name: b.name,
        deposit: b.deposit,
        image: b.image_url ? imageSrc(b.image_url) : undefined,
        items: ((b.equipment_bundle_items ?? []) as { equipment_id: string; quantity: number }[]).map(i => ({ equipmentId: i.equipment_id, quantity: i.quantity }))
      }))
      const samePair = (a: Bundle, b: Bundle) =>
        a.items.length === 2 && a.items.every(c => c.quantity === 1 && b.items.some(p => p.equipmentId === c.equipmentId))
      return [...bundles, ...shiftPairBundles(equipment.data ?? []).filter(p => !bundles.some(b => samePair(b, p)))]
    }).catch(err => {
      console.error('載入設備組合失敗:', err)
      bundlesPromise = null
      return []
    })
  }
  return bundlesPromise
}

/** loadBundles 的 hook 版（載入完成前為空陣列） */
export const useBundles = (): Bundle[] => {
  const [bundles, setBundles] = useState<Bundle[]>([])
  useEffect(() => {
    let mounted = true
    void loadBundles().then(b => { if (mounted) setBundles(b) })
    return () => { mounted = false }
  }, [])
  return bundles
}

// DB row → 前端 Equipment；可預約池以「在庫」為準（線下借出不在架上）
const mapRow = (row: EquipmentRow): Equipment => ({
  id: row.id,
  category: row.category,
  location: row.location ?? '',
  name: row.name,
  mainImage: imageSrc(row.image_url),
  originalQuantity: row.stock_quantity,
  deposit: row.deposit
})

let cache: EquipmentData | null = null
let inflight: Promise<EquipmentData> | null = null

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
let catalogFailed = false
let delistedIds: ReadonlySet<string> = new Set()
const emptyCatalog: EquipmentData = {}
export const loadEquipmentData = (refresh = false): Promise<EquipmentData> => {
  if (!refresh && !catalogFailed && cache) return Promise.resolve(cache)
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const { data, error } = await supabase
        .from('equipment')
        .select('*')
        .order('id')
      if (error) throw error
      if (!Array.isArray(data) || data.some(row => !Number.isInteger(row.stock_quantity) || row.stock_quantity < 0)) {
        throw new Error('Invalid equipment catalog')
      }
      const rows = data as EquipmentRow[]
      delistedIds = new Set(rows.filter(row => row.is_active === false).map(row => row.id))
      cache = Object.fromEntries(rows.filter(row => row.is_active !== false).map(row => [row.id, mapRow(row)]))
      catalogFailed = false
      return cache
    } catch (err) {
      catalogFailed = true
      throw err
    } finally {
      listeners.forEach(notify => notify())
      inflight = null
    }
  })()

  return inflight
}

export interface ReservedInfo {
  reserved: number // 整段最高單日佔用（同日加總）
  onHold: number   // 待繳全數釋出前後的最高單日佔用差額
}

/** 查詢指定時段各設備的佔用量（RPC，只回統計不含個資）。日期格式 YYYY-MM-DD */
export async function fetchEquipmentReserved(
  startDate: string,
  endDate: string
): Promise<Record<string, ReservedInfo>> {
  const { data, error } = await supabase.rpc('equipment_reserved', {
    p_start: startDate,
    p_end: endDate
  })
  if (error) throw error
  const rows = data as { item_id: string; reserved: number; on_hold: number }[]
  if (import.meta.env.DEV && !import.meta.env.TEST) rows.push(...(await import('./devFakeBookings')).fakeEquipmentReserved(startDate, endDate))
  const result: Record<string, ReservedInfo> = {}
  for (const row of rows) {
    const entry = (result[row.item_id] ??= { reserved: 0, onHold: 0 })
    entry.reserved += Number(row.reserved)
    entry.onHold += Number(row.on_hold)
  }
  return result
}

/**
 * 購物車設備在各自時段已被生效訂單佔用的量（含待繳押金 On Hold）。
 * 先送先贏：購物車不佔庫存，別人先送出，我車裡超過剩餘量的就要調整（同購物平台）。切回分頁、或 tick 變了（清單頁每分鐘＋送單被擋之後）重抓。
 */
export const useCartReserved = (cart: CartItem[], tick = 0) => {
  const [failed, setFailed] = useState(false)
  const periods = [...new Set(cart.filter(i => i.category === 'equipment').map(i => `${i.startDate}_${i.endDate}`))]
    .sort().join('|')
  const [map, setMap] = useState<Record<string, { range: Record<string, ReservedInfo>; daily: Record<string, Record<string, number>> | null }>>({})

  useEffect(() => {
    if (!periods) { setMap({}); return }
    let alive = true
    Promise.all(periods.split('|').map(async p => {
      const [s, e] = p.split('_')
      const { reserved: range, daily } = await loadEquipmentAvailability(s, e)
      return [p, { range, daily }] as const
    }))
      .then(entries => { if (alive) { setMap(Object.fromEntries(entries)); setFailed(false) } })
      .catch(() => { if (alive) { setMap({}); setFailed(true) } })
    return () => { alive = false }
  }, [periods, tick])

  const getReserved = useCallback(
    (item: CartItem) => {
      const m = map[`${item.startDate}_${item.endDate}`]
      return reservedFor(item, m?.range, m?.daily)
    },
    [map]
  )
  return { getReserved, failed, ready: !periods || periods.split('|').every(p => !!map[p]) }
}

/** 取得設備資料（載入完成前為空物件，庫存判斷會暫時視為 0） */
export const useEquipmentData = (): EquipmentData => {
  useEffect(() => {
    void loadEquipmentData().catch(err => console.error('載入設備資料失敗:', err))
  }, [])
  return useSyncExternalStore(subscribe, () => cache ?? emptyCatalog)
}
export const useCatalogFailed = () => useSyncExternalStore(subscribe, () => catalogFailed)
export const useDelistedEquipmentIds = () => useSyncExternalStore(subscribe, () => delistedIds)

/**
 * 該時段各設備「逐日」佔用量（部分時段可借用；supabase/partial-availability.sql）：item_id → { 'YYYY-MM-DD': 佔用件數 }。
 * RPC 還沒執行時會 throw，呼叫端退回整段判定（equipment_reserved）。
 */
export async function fetchEquipmentReservedDaily(
  startDate: string,
  endDate: string
): Promise<Record<string, Record<string, number>>> {
  const { data, error } = await supabase.rpc('equipment_reserved_daily', { p_start: startDate, p_end: endDate })
  if (error) throw error
  const rows = data as { item_id: string; day: string; reserved: number }[]
  if (import.meta.env.DEV && !import.meta.env.TEST) rows.push(...(await import('./devFakeBookings')).fakeEquipmentReservedDaily(startDate, endDate))
  const out: Record<string, Record<string, number>> = {}
  for (const row of rows) {
    const m = (out[row.item_id] ??= {})
    m[row.day] = (m[row.day] ?? 0) + Number(row.reserved)
  }
  return out
}

/** 設備頁的佔用（整段＋逐日；逐日 RPC 不在時 daily＝null，退回整段判定） */
export interface EquipmentAvailability {
  reserved: Record<string, ReservedInfo>
  daily: Record<string, Record<string, number>> | null
}
type DailyStock = { item_id: string; day: string; reserved: number; on_hold: number }

// 每天先合併真實及開發模式的訂單，再分別取「目前」和「待繳全數釋出後」的最高佔用。
export function summarizeStock(rows: DailyStock[]): EquipmentAvailability {
  const daily: Record<string, Record<string, number>> = {}
  const held: Record<string, Record<string, number>> = {}
  for (const { item_id: id, day, reserved, on_hold } of rows) {
    const totals = (daily[id] ??= {})
    const holds = (held[id] ??= {})
    totals[day] = (totals[day] ?? 0) + Number(reserved)
    holds[day] = (holds[day] ?? 0) + Number(on_hold)
  }
  const reserved: Record<string, ReservedInfo> = {}
  for (const [id, days] of Object.entries(daily)) {
    const peak = Math.max(...Object.values(days))
    const confirmed = Math.max(...Object.entries(days).map(([day, count]) => count - held[id][day]))
    reserved[id] = { reserved: peak, onHold: peak - confirmed }
  }
  return { reserved, daily }
}

async function fetchAvailability(startDate: string, endDate: string): Promise<EquipmentAvailability> {
  const { data, error } = await supabase.rpc('equipment_stock_calendar', { p_start: startDate, p_end: endDate })
  if (!error) {
    if (!Array.isArray(data) || data.some(r => !r || typeof r.item_id !== 'string' || typeof r.day !== 'string'
      || !Number.isInteger(r.reserved) || !Number.isInteger(r.on_hold) || r.reserved < 0 || r.on_hold < 0 || r.on_hold > r.reserved)) {
      throw new Error('Invalid equipment stock response')
    }
    if (import.meta.env.DEV && !import.meta.env.TEST) {
      const { fakeEquipmentReservedDaily } = await import('./devFakeBookings')
      return summarizeStock([...data, ...fakeEquipmentReservedDaily(startDate, endDate)])
    }
    return summarizeStock(data)
  }
  if (error.code !== 'PGRST202') throw error

  // SQL 尚未更新：舊版逐日查詢沒有待繳明細，先修正跨日佔用，待繳沿用舊統計並限制上限。
  const [reserved, daily] = await Promise.all([
    fetchEquipmentReserved(startDate, endDate),
    fetchEquipmentReservedDaily(startDate, endDate)
  ])
  for (const [id, days] of Object.entries(daily ?? {})) {
    const peak = Math.max(0, ...Object.values(days))
    reserved[id] = { reserved: peak, onHold: Math.min(peak, reserved[id]?.onHold ?? 0) }
  }
  return { reserved, daily }
}

// 留一份在記憶體（2026-12-18 Bernard：點進設備頁先畫「沒人借」再閃成真的狀態）：同一段日期再打開直接畫手上那份、背景再抓新的；
// 選日期時 DateSelectionProvider 就先抓（不用等進設備頁）。同一段日期同時只會有一個請求在跑
const availCache = new Map<string, EquipmentAvailability>()
const availInflight = new Map<string, Promise<EquipmentAvailability>>()
export const cachedEquipmentAvailability = (startDate: string, endDate: string) => availCache.get(`${startDate}_${endDate}`)
export function loadEquipmentAvailability(startDate: string, endDate: string): Promise<EquipmentAvailability> {
  const key = `${startDate}_${endDate}`
  let p = availInflight.get(key)
  if (!p) {
    p = Promise.all([fetchAvailability(startDate, endDate), loadEquipmentData(true)])
      .then(([v]) => {
        availCache.set(key, v)
        return v
      })
      .catch(err => { availCache.delete(key); throw err })
      .finally(() => availInflight.delete(key))
    availInflight.set(key, p)
  }
  return p
}

/** 設備現況展開的一筆借用（supabase/status-bookings.sql）。borrower 只有登入才有：「學號 王O明」；days＝分時段設備只佔的那幾天 */
export interface EquipmentBooking {
  quantity: number
  start: string
  end: string
  days: string[] | null
  status: 'pending' | 'in-progress' | 'overdue'
  borrower: string | null
  /** 使用原因（只有登入才有；supabase/status-bookings.sql 還沒重貼時也是 null） */
  reason: string | null
}

/** 該時段各設備的逐筆借用：item_id → 依起租日排的每一筆。RPC 還沒執行時會 throw，現況表就不給展開 */
export async function fetchEquipmentBookings(startDate: string, endDate: string): Promise<Record<string, EquipmentBooking[]>> {
  const { data, error } = await supabase.rpc('equipment_bookings', { p_start: startDate, p_end: endDate })
  if (error) throw error
  const rows = data as { item_id: string; quantity: number; start_date: string; end_date: string; days: string[] | null; status: EquipmentBooking['status']; borrower: string | null; reason?: string | null }[]
  if (import.meta.env.DEV && !import.meta.env.TEST) rows.push(...(await import('./devFakeBookings')).fakeEquipmentBookings(startDate, endDate))
  const out: Record<string, EquipmentBooking[]> = {}
  for (const r of rows) {
    ;(out[r.item_id] ??= []).push({ quantity: r.quantity, start: r.start_date, end: r.end_date, days: r.days, status: r.status, borrower: r.borrower, reason: r.reason ?? null })
  }
  return out
}
