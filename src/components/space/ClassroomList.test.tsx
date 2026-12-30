import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import ClassroomList from './ClassroomList'

vi.mock('../../hooks/useCart', () => ({ useCart: () => ({ cart: [], isSuspended: false }) }))
vi.mock('../../contexts/DateSelectionContext', () => ({
  useDateSelection: () => ({ getCurrentSpaceDates: () => ({ startDate: new Date(2030, 0, 1), endDate: new Date(2030, 0, 3) }) })
}))
afterEach(cleanup)

const room = (id: string) => ({ id, name: `${id} 教室`, enName: id, price: 5000, image: '' })

it('加入鈕直接加入；點列開明細，明細加入後留在明細；借走的看得到明細、不能加', async () => {
  const onAdd = vi.fn()
  render(<MemoryRouter><ClassroomList classrooms={[room('A503'), room('A507')]} occupiedIds={['A507']} onHoldIds={['A507']} onAdd={onAdd} /></MemoryRouter>)
  const buttons = screen.getAllByLabelText('加入清單') as HTMLButtonElement[]
  fireEvent.click(buttons[0])
  expect(onAdd).toHaveBeenCalledTimes(1)
  expect(buttons[1].disabled).toBe(true)

  const detail = screen.getByRole('dialog', { name: '教室明細', hidden: true })
  await act(async () => { fireEvent.click(screen.getByLabelText('A503 教室：查看明細')) })
  expect(detail.className).not.toContain('translate-x-full')
  await act(async () => { fireEvent.click(within(detail).getByRole('button', { name: '加入清單' })) })
  expect(detail.className).not.toContain('translate-x-full')
  expect(onAdd).toHaveBeenCalledTimes(2)
  expect(onAdd).toHaveBeenLastCalledWith('A503')

  await act(async () => { fireEvent.click(within(detail).getByRole('button', { name: '返回' })) })
  expect(detail.className).toContain('translate-x-full')
  await act(async () => { fireEvent.click(screen.getByLabelText('A507 教室：查看明細')) })
  expect(within(detail).getByRole('heading').textContent).toBe('A507 教室')
  expect((within(detail).getByRole('button', { name: '加入清單' }) as HTMLButtonElement).disabled).toBe(true)
})
