import { describe, expect, it, vi } from 'vitest'
import { summarizeStock } from './equipmentService'
import { reservedFor } from '../components/cart/cartHelpers'

vi.mock('./supabase', () => ({ supabase: {} }))

describe('跨日庫存', () => {
  const item = { id: 'camera', name: '相機', startDate: '2026-12-21', endDate: '2026-12-23' }
  const row = (day: string, reserved: number, on_hold: number) =>
    ({ item_id: item.id, day, reserved, on_hold })

  it('同日加總、跨日取最高，購物車與型錄使用同一個數量', () => {
    const { reserved, daily } = summarizeStock([
      row(item.startDate, 4, 4), row(item.endDate, 2, 2), row(item.endDate, 3, 3)
    ])
    expect(daily?.camera).toEqual({ '2026-12-21': 4, '2026-12-23': 5 })
    expect(reserved.camera).toEqual({ reserved: 5, onHold: 5 })
    expect(10 - reservedFor(item, reserved, daily)).toBe(5)
  })

  it('待繳釋出後限制整段庫存的日期可能改變', () => {
    const { reserved } = summarizeStock([row(item.startDate, 8, 0), row(item.endDate, 9, 6)])
    expect(reserved.camera).toEqual({ reserved: 9, onHold: 1 })
  })

  it('其他日期的待繳即使全部取消，整段仍無法多借', () => {
    const { reserved } = summarizeStock([row(item.startDate, 10, 0), row(item.endDate, 10, 10)])
    expect(reserved.camera).toEqual({ reserved: 10, onHold: 0 })
  })

  it('沒有訂單時佔用為零', () => {
    const { reserved, daily } = summarizeStock([])
    expect(reservedFor(item, reserved, daily)).toBe(0)
  })
})
