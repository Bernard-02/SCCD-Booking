import { useCallback, useEffect, useRef, useState } from 'react'
import { cachedEquipmentAvailability, loadEquipmentAvailability, loadEquipmentData, useCatalogFailed, type EquipmentAvailability } from '../services/equipmentService'
import { useAutoRefresh } from './useAutoRefresh'

type Snapshot = { key: string; data?: EquipmentAvailability; failed?: boolean }

/** 日期切換後不能使用上一段的庫存，舊請求也不能覆寫新結果。 */
export function useEquipmentStock(start: string | null, end: string | null) {
  const key = start && end ? start + '_' + end : ''
  const catalogFailed = useCatalogFailed()
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
    key, data: start && end ? cachedEquipmentAvailability(start, end) : undefined
  }))
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    if (!start || !end) return
    const current = generation.current
    try {
      const data = await loadEquipmentAvailability(start, end)
      if (current !== generation.current) return
      setSnapshot({ key, data })
      return data
    } catch {
      if (current === generation.current) setSnapshot({ key, failed: true })
    }
  }, [start, end, key])

  useEffect(() => {
    setSnapshot({ key, data: start && end ? cachedEquipmentAvailability(start, end) : undefined })
    void refresh()
    const onFocus = () => { if (!document.hidden) void refresh() }
    window.addEventListener('focus', onFocus)
    return () => {
      generation.current++
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh, key, start, end])
  useAutoRefresh(() => key ? refresh() : loadEquipmentData(true).catch(() => undefined))

  const failed = catalogFailed || (snapshot.key === key && !!snapshot.failed)
  const data = !failed && snapshot.key === key ? snapshot.data : undefined
  return { data, refresh, failed, loading: !!key && !failed && !data }
}
