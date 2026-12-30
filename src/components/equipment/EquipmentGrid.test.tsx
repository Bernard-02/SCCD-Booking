import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import EquipmentGrid from './EquipmentGrid'
import type { CartItem } from '../../types/equipment'

const { rpc, add } = vi.hoisted(() => ({ rpc: vi.fn(), add: vi.fn(() => ({ ok: true })) }))
const changeDates = vi.hoisted(() => vi.fn())
const existing = vi.hoisted(() => ({ units: 0 }))
const pendingCart = vi.hoisted(() => ({ items: [] as CartItem[] }))
vi.mock('../cart/cartHelpers', async importOriginal => ({
  ...await importOriginal<typeof import('../cart/cartHelpers')>(),
  readCart: () => pendingCart.items
}))
vi.mock('../../services/supabase', () => ({
  supabase: {
    rpc,
    from: () => ({ select: () => ({ order: async () => ({
      data: [
        { id: 'camera', name: '相機', category: '攝影', stock_quantity: 6, deposit: 100 },
        ...pendingCart.items.map(item => ({ ...item, category: '攝影', stock_quantity: Math.max(3, item.quantity) }))
      ]
    }) }) })
  }
}))
vi.mock('../../services/ordersService', () => ({ fetchClosedDates: async () => new Set() }))
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true }) }))
vi.mock('../../hooks/useCart', () => ({
  takePendingSelection: () => null,
  useCart: () => ({
    cart: pendingCart.items, bundles: [], getCartQuantity: () => 0,
    checkLittleBookingLimit: (item: CartItem | CartItem[], base = pendingCart.items) => ({
      allowed: existing.units + [...base, ...[item].flat()].reduce((total, entry) => total + entry.quantity, 0) <= 9
    }),
    addToCart: add
  })
}))
vi.mock('../../contexts/DateSelectionContext', () => ({
  useDateSelection: () => ({
    setEquipmentDates: changeDates,
    getCurrentEquipmentDates: () => ({ startDate: new Date(2030, 0, 1), endDate: new Date(2030, 0, 3), bookingType: 'little' })
  })
}))

const booking = { item_id: 'camera', day: '2030-01-02', reserved: 4, on_hold: 1 }
const renderGrid = async () => {
  await act(async () => {
    render(<MemoryRouter><EquipmentGrid selectedCategory="全部" statusFilters={new Set()} /></MemoryRouter>)
  })
}
beforeEach(() => {
  vi.useFakeTimers()
  rpc.mockReset().mockResolvedValue({ data: [booking] })
  add.mockClear()
  existing.units = 0
  pendingCart.items = []
  changeDates.mockClear()
})
afterEach(() => { cleanup(); vi.useRealTimers() })

it('部分時段以調整後的清單檢查 9 件上限', async () => {
  pendingCart.items = [{
    id: 'tripod', name: '腳架', category: 'equipment', quantity: 9, deposit: 0, image: '',
    startDate: '2030-01-01', endDate: '2030-01-03', bookingType: 'little'
  }]
  rpc.mockResolvedValue({ data: [booking, { item_id: 'tripod', day: '2030-01-01', reserved: 3, on_hold: 0 }] })
  await renderGrid()
  fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '3' } })
  fireEvent.click(screen.getAllByLabelText('加入清單')[0])
  fireEvent.click(screen.getByRole('button', { name: /^1\/3 – 1\/3，/ }))
  const confirm = screen.getByRole('button', { name: '變更日期並加入' }) as HTMLButtonElement
  expect(confirm.disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /^1\/1 – 1\/1，/ }))
  expect(confirm.disabled).toBe(false)
  fireEvent.click(confirm)
  expect(screen.getByText('將減少數量')).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '確認變更並加入' })) })
  expect(add).toHaveBeenCalledWith([expect.objectContaining({ id: 'camera', quantity: 3 })],
    [expect.objectContaining({ id: 'tripod', quantity: 6 })])
})

it('一般加入時，清單中另一件設備缺貨不會擋下新設備', async () => {
  pendingCart.items = [{
    id: 'tripod', name: '腳架', category: 'equipment', quantity: 1, deposit: 0, image: '',
    startDate: '2030-01-01', endDate: '2030-01-03', bookingType: 'little'
  }]
  rpc.mockResolvedValue({ data: [booking, { item_id: 'tripod', day: '2030-01-02', reserved: 3, on_hold: 0 }] })
  await renderGrid()
  await act(async () => { fireEvent.click(screen.getAllByLabelText('加入清單')[0]) })
  expect(add).toHaveBeenCalledWith([expect.objectContaining({ id: 'camera', quantity: 1 })])
  expect(screen.getByRole('status').textContent).toContain('相機')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(changeDates).not.toHaveBeenCalled()
})

it.each([1, 3])('改期可以確認，清單有 %i 件庫存被佔用時依預告調整', async reserved => {
  pendingCart.items = [{
    id: 'tripod', name: '腳架', category: 'equipment', quantity: 3, deposit: 0, image: '/tripod.webp',
    startDate: '2030-01-01', endDate: '2030-01-03', bookingType: 'little'
  }]
  rpc.mockResolvedValue({ data: [booking, { item_id: 'tripod', day: '2030-01-01', reserved, on_hold: 0 }] })
  await renderGrid()
  fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '3' } })
  fireEvent.click(screen.getAllByLabelText('加入清單')[0])
  const warning = reserved === 3 ? '將從清單移除' : '將減少數量'
  expect(screen.queryByText(warning)).toBeNull()
  expect(screen.getByRole('heading', { name: /相機.*只有部分天數可借/ })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: '確認清單變更' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '變更日期並加入' }))
  expect(screen.getByRole('heading', { name: '確認清單變更' })).toBeTruthy()
  expect(screen.getByText(warning)).toBeTruthy()
  const changedItem = screen.getByText(warning).closest('li')
  expect(changedItem?.querySelector('img')?.getAttribute('src')).toBeTruthy()
  expect(changedItem?.textContent).toContain(`3 → ${3 - reserved}`)
  expect(add).not.toHaveBeenCalled()
  expect(changeDates).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '返回選時段' }))
  act(() => { vi.advanceTimersByTime(200) })
  fireEvent.click(screen.getByRole('button', { name: /^1\/3 – 1\/3，/ }))
  expect(screen.getByRole('button', { name: '變更日期並加入' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^1\/1 – 1\/1，/ }))
  fireEvent.click(screen.getByRole('button', { name: '變更日期並加入' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '確認變更並加入' })) })
  expect(add).toHaveBeenCalledWith(
    [expect.objectContaining({ id: 'camera', quantity: 3, endDate: '2030-01-01' })],
    reserved === 3 ? [] : [expect.objectContaining({ id: 'tripod', quantity: 2, endDate: '2030-01-01' })]
  )
  expect(changeDates).toHaveBeenCalledTimes(1)
})

it('已有 4 件時，數量最多加到 5：＋ 與直接輸入都停住並說明原因，仍可選部分時段', async () => {
  existing.units = 4
  await renderGrid()
  const input = screen.getByRole('spinbutton') as HTMLInputElement
  const more = screen.getByLabelText('增加')
  fireEvent.change(input, { target: { value: '4' } })
  expect(more.getAttribute('aria-disabled')).toBeNull()
  fireEvent.click(more)
  expect(input.value).toBe('5')
  expect(more.getAttribute('aria-disabled')).toBe('true')
  expect(screen.queryByText('小量設備最多 9 件')).toBeNull()
  fireEvent.click(more)
  expect(input.value).toBe('5')
  expect(screen.getByRole('alert').textContent).toBe('小量設備最多 9 件')
  fireEvent.change(input, { target: { value: '6' } })
  expect(input.value).toBe('5')
  const button = screen.getByLabelText('加入清單') as HTMLButtonElement
  expect(button.getAttribute('aria-disabled')).toBe('false')
  fireEvent.click(button)
  expect(screen.getByText('可借的時段')).toBeTruthy()
})

it('清單已滿 9 件時，加入鈕點了說明原因、不加入', async () => {
  existing.units = 9
  await renderGrid()
  const button = screen.getByLabelText('加入清單')
  expect(button.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button)
  expect(screen.getByRole('alert').textContent).toBe('小量設備最多 9 件')
  expect(add).not.toHaveBeenCalled()
})

it('整段沒有一天有庫存時加入鈕不能點擊', async () => {
  rpc.mockResolvedValue({ data: [1, 2, 3].map(d => ({ ...booking, day: '2030-01-0' + d, reserved: 6 })) })
  await renderGrid()
  const button = screen.getByLabelText('加入清單') as HTMLButtonElement
  expect(button.disabled).toBe(true)
  fireEvent.click(button)
  expect(add).not.toHaveBeenCalled()
})

it('數量超過整段上限仍顯示 2 (6)，括號沿用主數字字級，背景刷新保留輸入', async () => {
  await renderGrid()
  const input = screen.getByRole('spinbutton') as HTMLInputElement
  fireEvent.change(input, { target: { value: '3' } })
  const label = screen.getByText('(6)')
  expect(label.classList.contains('text-2xs')).toBe(false)
  expect(label.parentElement?.textContent).toBe('2 (6)')
  expect(label.classList.contains('text-gray-light')).toBe(true)
  const info = screen.getByLabelText('括號內是部分時段最多可借的數量')
  fireEvent.focus(info)
  const tooltip = screen.getByRole('tooltip')
  expect(tooltip.parentElement).toBe(document.body)
  expect(tooltip.style.top).toBe('12px')
  fireEvent.keyDown(info, { key: 'Escape' })
  expect(screen.queryByRole('tooltip')).toBeNull()
  rpc.mockResolvedValue({ data: [] })
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(screen.queryByText('(6)')).toBeNull()
  expect(input.value).toBe('3')
})

it('切回分頁讀取失敗就清除舊數量、禁止加入，重試成功才恢復', async () => {
  await renderGrid()
  rpc.mockResolvedValueOnce({ error: { code: 'offline' } })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(screen.getByRole('alert').textContent).toContain('重新整理')
  expect(screen.getAllByText('-')).toHaveLength(2) // 可借、待繳押金
  expect((screen.getByRole('spinbutton') as HTMLInputElement).disabled).toBe(true)
  expect((screen.getByLabelText('加入清單') as HTMLButtonElement).disabled).toBe(true)
  await act(async () => { fireEvent.click(screen.getByText('重試')) })
  expect(screen.queryByRole('alert')).toBeNull()
  expect((screen.getByRole('spinbutton') as HTMLInputElement).disabled).toBe(false)
  await act(async () => { fireEvent.click(screen.getByLabelText('加入清單')) })
  expect(add).toHaveBeenCalledTimes(1)
})

it('確認縮短時段時重新檢查，失敗不改原日期也不加入', async () => {
  await renderGrid()
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
  fireEvent.click(screen.getByLabelText('加入清單'))
  rpc.mockResolvedValueOnce({ data: null, error: { code: 'offline' } })
  await act(async () => { fireEvent.click(screen.getByText('加入清單')) })
  expect(add).not.toHaveBeenCalled()
  expect(changeDates).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toContain('重新整理')
})

it('縮短時段後只比較所選那幾天的最高佔用', async () => {
  await renderGrid()
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
  fireEvent.click(screen.getByLabelText('加入清單'))
  await act(async () => { fireEvent.click(screen.getByText('加入清單')) })
  expect(add).toHaveBeenCalledWith([expect.objectContaining({
    id: 'camera', startDate: '2030-01-01', endDate: '2030-01-01', quantity: 3
  })], [])
  expect(changeDates).toHaveBeenCalledTimes(1)
})

it('加入前再查，最後一件被借走時不寫入清單', async () => {
  await renderGrid()
  rpc.mockResolvedValueOnce({ data: [{ ...booking, reserved: 6 }] })
  await act(async () => { fireEvent.click(screen.getByLabelText('加入清單')) })
  expect(add).not.toHaveBeenCalled()
  expect(screen.getByText('(6)').parentElement?.textContent).toBe('0 (6)')
})

it('點卡片開明細、加入鈕直接加入；明細調過數量沒加入就返回，數量回到 1；明細加入後留在明細', async () => {
  await renderGrid()
  await act(async () => { fireEvent.click(screen.getByLabelText('相機：查看明細')) })
  const detail = screen.getByRole('dialog', { name: '設備明細' })
  expect(detail.className).not.toContain('translate-x-full')
  await act(async () => { fireEvent.click(within(detail).getByRole('button', { name: '增加' })) })
  await act(async () => { fireEvent.click(within(detail).getByRole('button', { name: '返回' })) })
  expect(detail.className).toContain('translate-x-full')
  await act(async () => { fireEvent.click(screen.getByLabelText('加入清單')) })
  expect(add).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'camera', quantity: 1 })])
  expect(detail.className).toContain('translate-x-full')
  await act(async () => { fireEvent.click(screen.getByLabelText('相機：查看明細')) })
  await act(async () => { fireEvent.click(within(detail).getByRole('button', { name: '增加' })) })
  await act(async () => { fireEvent.click(within(detail).getByRole('button', { name: '加入清單' })) })
  expect(detail.className).not.toContain('translate-x-full')
  expect(add).toHaveBeenCalledTimes(2)
  expect(add).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'camera', quantity: 2 })])
})
