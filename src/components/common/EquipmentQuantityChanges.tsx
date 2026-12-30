import { useT } from '../../stores/langStore'

export interface EquipmentQuantityChange {
  id: string
  name: string
  image: string
  requested: number
  available: number
  delisted?: boolean
}

export default function EquipmentQuantityChanges({ items, applied = false }: {
  items: EquipmentQuantityChange[]
  applied?: boolean
}) {
  const t = useT()
  if (!items.length) return null

  return (
    <ul
      tabIndex={0}
      aria-label={t('Affected equipment', '受影響的設備')}
      className="mt-3 max-h-[min(16rem,35dvh)] space-y-2 overflow-y-auto overscroll-contain focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-white"
    >
      {items.map(({ id, name, image, requested, available, delisted }) => (
        <li key={id} className="flex items-center gap-3 rounded-2xl border-[1.5px] border-gray-mid p-3 max-md:gap-2 max-md:p-2">
          {image && <img src={image} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover max-md:h-9 max-md:w-9" />}
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm text-white">{name}</p>
            <p className="text-2xs text-orange">
              {delisted
                ? (applied ? t('Delisted and removed from your list', '設備已下架，已從清單移除') : t('Delisted and will be removed', '設備已下架，將從清單移除'))
                : available === 0
                ? (applied ? t('Removed from your list', '已從清單移除') : t('Will be removed', '將從清單移除'))
                : (applied ? t('Quantity reduced', '已減少數量') : t('Quantity will be reduced', '將減少數量'))}
            </p>
          </div>
                <span className="shrink-0 whitespace-nowrap text-right text-sm text-gray-light font-english tabular-nums">
            <span className="sr-only">{t(`Quantity from ${requested} to ${available}`, `數量從 ${requested} 件變為 ${available} 件`)}</span>
            <span aria-hidden="true">{requested} → <span className="text-orange">{available}</span></span>
          </span>
        </li>
      ))}
    </ul>
  )
}
