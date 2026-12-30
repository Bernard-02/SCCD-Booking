import { expect, it } from 'vitest'
import { subtractSubmittedItems } from './cartHelpers'
import type { CartItem } from '../../types/equipment'

it('只扣除已送出的數量，保留等待回應時增加的設備、數量和改期品項', () => {
  const submitted: CartItem = {
    id: 'camera', name: '相機', category: 'equipment', quantity: 2,
    startDate: '2030-01-01', endDate: '2030-01-02', deposit: 100, image: ''
  }
  const added = { ...submitted, id: 'tripod', quantity: 1 }
  const rescheduled = { ...submitted, startDate: '2030-01-03', endDate: '2030-01-04' }
  const current = [{ ...submitted, quantity: 3 }, added, rescheduled]
  expect(subtractSubmittedItems(current, [submitted])).toEqual([
    { ...submitted, quantity: 1 }, added, rescheduled
  ])
})
