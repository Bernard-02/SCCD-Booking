/**
 * 空間資料來源：Supabase public.space（編號區塊＋教室）+ 佔用查詢
 * 取代 SpaceAreaMap 裡寫死的 mockAreaBlocksData。
 * 區塊定義（id→區域/押金）模組層快取；佔用狀態依所選時段即時查詢。
 */

import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { CartItem } from '../types/equipment'

interface SpaceBlock {
  area: string   // square / corridor / front-terrace / back-terrace / glass-wall / pillar / classroom
  deposit: number
  name: string | null
  en_name?: string | null   // 教室英文名稱（後台可改，supabase/item-en-names.sql）
  image_url?: string | null // 教室圖（後台上傳；null＝沿用 /Images/{id}.webp）
}

type SpaceBlocksMap = Record<string, SpaceBlock>

let cache: SpaceBlocksMap | null = null
// 後台關閉（is_active=false）的空間 id：前台可檢視、不能選（地圖畫停用色）；資料另留一份給現況表列出來（標「不開放」）
let closedIds: ReadonlySet<string> = new Set()
let closedBlocks: SpaceBlocksMap = {}
let inflight: Promise<SpaceBlocksMap> | null = null

const loadSpaceBlocks = (): Promise<SpaceBlocksMap> => {
  if (cache) return Promise.resolve(cache)
  if (inflight) return inflight

  inflight = (async () => {
    try {
      // select('*')：image_url 欄位的 SQL（space-edit-images.sql）尚未執行時也不會壞
      // 全部撈（space 為 public read），開放的進 cache、關閉的另存 closedIds
      const { data, error } = await supabase
        .from('space')
        .select('*')
      if (error) throw error
      const rows = data as (SpaceBlock & { id: string; is_active: boolean })[]
      const toMap = (active: boolean): SpaceBlocksMap => Object.fromEntries(
        rows.filter(row => row.is_active === active).map(row => [
          row.id,
          { area: row.area, deposit: row.deposit, name: row.name, en_name: row.en_name, image_url: row.image_url }
        ])
      )
      cache = toMap(true)
      closedBlocks = toMap(false)
      closedIds = new Set(Object.keys(closedBlocks))
      return cache
    } finally {
      inflight = null
    }
  })()

  return inflight
}

/** 取得空間區塊定義：只含開放中的（is_active=true；載入完成前為空物件） */
export const useSpaceCatalog = () => {
  const [failed, setFailed] = useState(false)
  const [data, setData] = useState<SpaceBlocksMap>(cache ?? {})

  useEffect(() => {
    if (cache) return
    let mounted = true
    loadSpaceBlocks()
      .then(d => { if (mounted) setData(d) })
      .catch(() => { if (mounted) setFailed(true) })
    return () => { mounted = false }
  }, [])

  return { data, failed }
}

export const useSpaceBlocks = (): SpaceBlocksMap => useSpaceCatalog().data

/** 後台關閉的空間 id（與 useSpaceBlocks 同一次載入，載入完成時一起更新） */
export const useClosedSpaceIds = (): ReadonlySet<string> => {
  useSpaceBlocks()
  return closedIds
}

/** 後台關閉的空間（例：A508、後陽台）：只給現況表列出來，不能借 */
export const useClosedSpaceBlocks = (): SpaceBlocksMap => {
  useSpaceBlocks()
  return closedBlocks
}

/** 查詢指定時段被佔用的空間 id（區塊＋教室），onHold＝其中押金還沒繳的。日期格式 YYYY-MM-DD */
async function fetchOccupiedSpaces(startDate: string, endDate: string): Promise<{ ids: string[]; onHold: string[] }> {
  const { data, error } = await supabase.rpc('space_occupied', {
    p_start: startDate,
    p_end: endDate
  })
  if (error) throw error
  const rows = data as { item_id: string; on_hold?: boolean }[] // on_hold：orders-rpc.sql 2026-12-18 版才有
  if (import.meta.env.DEV && !import.meta.env.TEST) rows.push(...(await import('./devFakeBookings')).fakeSpaceOccupied(startDate, endDate))
  return { ids: rows.map(row => row.item_id), onHold: rows.filter(row => row.on_hold).map(row => row.item_id) }
}

/**
 * 購物車裡的空間（格子／教室）在各自時段是不是已經被別人的訂單借走。
 * 先送先贏、購物車不佔位（同設備的 equipmentService.useCartReserved）；tick 變了（清單頁每分鐘＋送單被擋之後）重抓。
 */
export const useCartTakenSpaces = (cart: CartItem[], tick = 0) => {
  const [failed, setFailed] = useState(false)
  const periods = [...new Set(cart.filter(i => i.category !== 'equipment').map(i => `${i.startDate}_${i.endDate}`))]
    .sort().join('|')
  const [map, setMap] = useState<Record<string, string[]>>({})

  useEffect(() => {
    if (!periods) { setMap({}); return }
    let alive = true
    Promise.all(periods.split('|').map(p => {
      const [s, e] = p.split('_')
      return fetchOccupiedSpaces(s, e).then(r => [p, r.ids] as const)
    }))
      .then(entries => { if (alive) { setMap(Object.fromEntries(entries)); setFailed(false) } })
      .catch(() => { if (alive) { setMap({}); setFailed(true) } })
    return () => { alive = false }
  }, [periods, tick])

  const isTaken = useCallback(
    (item: CartItem) => item.category !== 'equipment' && !!map[`${item.startDate}_${item.endDate}`]?.includes(item.id),
    [map]
  )
  return { isTaken, failed, ready: !periods || periods.split('|').every(p => !!map[p]) }
}

/** 該時段各空間被佔用的「日子」（部分時段可借用；supabase/partial-availability.sql）：id → Set<'YYYY-MM-DD'>。RPC 沒執行時 throw */
async function fetchOccupiedSpacesDaily(startDate: string, endDate: string): Promise<Record<string, Set<string>>> {
  const { data, error } = await supabase.rpc('space_occupied_daily', { p_start: startDate, p_end: endDate })
  if (error) throw error
  const rows = data as { item_id: string; day: string }[]
  if (import.meta.env.DEV && !import.meta.env.TEST) rows.push(...(await import('./devFakeBookings')).fakeSpaceOccupiedDaily(startDate, endDate))
  const out: Record<string, Set<string>> = {}
  for (const row of rows) (out[row.item_id] ??= new Set()).add(row.day)
  return out
}

/** 空間頁的佔用（整段被佔的 id＋逐日；逐日 RPC 不在時 days＝null，全部當整段已租） */
interface SpaceAvailability {
  ids: string[]
  onHold: string[] // 佔著的單押金還沒繳（教室列表的「待繳押金」）
  days: Record<string, Set<string>> | null
}
// 留一份在記憶體、選了日期就先抓（2026-12-18 Bernard，同設備頁 equipmentService.loadEquipmentAvailability：點進空間頁先畫「沒人借」再閃成真的狀態）。
// 同一段日期再打開直接畫手上那份、背景再抓新的；同時只會有一個請求在跑
const occCache = new Map<string, SpaceAvailability>()
const occInflight = new Map<string, Promise<SpaceAvailability>>()
export const cachedSpaceAvailability = (startDate: string, endDate: string) => occCache.get(`${startDate}_${endDate}`)
export function loadSpaceAvailability(startDate: string, endDate: string): Promise<SpaceAvailability> {
  const key = `${startDate}_${endDate}`
  let p = occInflight.get(key)
  if (!p) {
    p = Promise.all([
      fetchOccupiedSpaces(startDate, endDate),
      fetchOccupiedSpacesDaily(startDate, endDate)
    ])
      .then(([occ, days]) => { const v = { ...occ, days }; occCache.set(key, v); return v })
      .catch(err => { occCache.delete(key); throw err })
      .finally(() => occInflight.delete(key))
    occInflight.set(key, p)
  }
  return p
}

/** 空間現況的一筆借用（supabase/status-bookings.sql）。borrower、reason 只有登入才有：「學號 王O明」、使用原因 */
export interface SpaceBooking {
  start: string
  end: string
  status: 'pending' | 'in-progress' | 'overdue'
  borrower: string | null
  reason: string | null
}

/** 該時段各空間的逐筆借用：空間 id → 依起租日排的每一筆 */
export async function fetchSpaceBookings(startDate: string, endDate: string): Promise<Record<string, SpaceBooking[]>> {
  const { data, error } = await supabase.rpc('space_bookings', { p_start: startDate, p_end: endDate })
  if (error) throw error
  const rows = data as { item_id: string; start_date: string; end_date: string; status: SpaceBooking['status']; borrower: string | null; reason?: string | null }[]
  if (import.meta.env.DEV && !import.meta.env.TEST) rows.push(...(await import('./devFakeBookings')).fakeSpaceBookings(startDate, endDate))
  const out: Record<string, SpaceBooking[]> = {}
  // reason：SQL 還沒重貼（舊版沒有這欄）時是 undefined，當作沒寫
  for (const r of rows) {
    ;(out[r.item_id] ??= []).push({ start: r.start_date, end: r.end_date, status: r.status, borrower: r.borrower, reason: r.reason ?? null })
  }
  return out
}

/** 今天之後下一個寒暑假封鎖的第一天（rental_blackouts，公開可讀；後台營業時間頁設定）；沒設定＝null */
export async function fetchNextBreak(today: string): Promise<string | null> {
  const { data, error } = await supabase.from('rental_blackouts').select('start_date').gt('start_date', today).order('start_date').limit(1)
  if (error) throw error
  return data[0]?.start_date ?? null
}
