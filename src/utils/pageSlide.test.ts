/**
 * pageSlide 測試：沒有 View Transitions 的瀏覽器直接換頁；有的話等新頁畫出來（pageReady）才放行，等太久就不播動畫
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { pageReady, slidePage } from './pageSlide'

type Doc = { startViewTransition?: (cb: () => Promise<void>) => { skipTransition: () => void; finished: Promise<void> } }
const doc = document as unknown as Doc
const root = document.documentElement

// 假的 startViewTransition：跑 callback，callback 的 promise 好了 finished 才好
const mockVT = () => {
  const skipTransition = vi.fn()
  doc.startViewTransition = cb => ({ skipTransition, finished: cb() })
  return skipTransition
}

afterEach(() => {
  delete doc.startViewTransition
  delete root.dataset.slide
  vi.useRealTimers()
})

describe('slidePage', () => {
  it('瀏覽器沒有 View Transitions：直接換頁', () => {
    const go = vi.fn()
    slidePage('push', go)
    expect(go).toHaveBeenCalledOnce()
    expect(root.dataset.slide).toBeUndefined()
  })

  it('新頁畫出來（pageReady）才放行；播的時候連點不會再換一次', async () => {
    const skip = mockVT()
    const go = vi.fn()
    slidePage('push', go)
    slidePage('push', go)
    expect(go).toHaveBeenCalledOnce()
    expect(root.dataset.slide).toBe('push')
    pageReady()
    await Promise.resolve()
    await Promise.resolve()
    expect(root.dataset.slide).toBeUndefined()
    expect(skip).not.toHaveBeenCalled()
  })

  it('1 秒內新頁沒出來：不播動畫、放行', async () => {
    vi.useFakeTimers()
    const skip = mockVT()
    slidePage('pop', vi.fn())
    await vi.advanceTimersByTimeAsync(1000)
    expect(skip).toHaveBeenCalledOnce()
    expect(root.dataset.slide).toBeUndefined()
  })
})
