/**
 * OrderReceipt 組件
 * A4 收據模板（白底，供 html2canvas 擷取成 PDF）。跟介面語言走：中文介面只有中文、英文介面只有英文（2026-12-04 Bernard，原本中英並列）；
 * 品項名稱用 useItemName（英文介面有 en_name 就用，沒有退回中文）。借用人姓名、使用原因是使用者填的，照原樣。
 * downloadReceiptPdf：jspdf／html2canvas 點下載時才動態載入，不進 Profile 頁的初始 bundle。
 */

import React from 'react'
import { formatDateRange, formatOrderTime } from './OrderDetail'
import type { Receipt } from './OrderDetail'
import { useBundles, useItemName } from '../../services/equipmentService'
import { splitIntoSets } from '../../utils/bundleUtils'
import { daysLabel } from '../../utils/timeUtils'
import { elementsToPdf } from '../../utils/pdf'
import { useT } from '../../stores/langStore'

const OrderReceipt = React.forwardRef<HTMLDivElement, { receipt: Receipt }>(({ receipt }, ref) => {
  const t = useT()
  const itemName = useItemName()
  const spaceItems = receipt.items.filter(i => i.category !== 'equipment')
  const equipmentItems = receipt.items.filter(i => i.category === 'equipment')
  const equipmentSets = splitIntoSets(equipmentItems, useBundles())
  // 括號、頓號跟著語言：中文全形（）、，英文半形 ( ) ,
  const paren = (s: string) => t(` (${s})`, `（${s}）`)
  const sep = t(', ', '、')

  // 設備＝小量／大量；空間單 'little'＝個人、'mass-group'＝團體
  const type = receipt.items[0]?.bookingType
  const typeLabel = receipt.items[0]?.category === 'equipment'
    ? (type === 'mass-personal' || type === 'mass-group' ? t('Mass', '大量') : t('Light', '小量'))
    : (type === 'mass-group' ? t('Group', '團體') : t('Personal', '個人'))

  const label = 'text-xs text-black mb-1 font-bold'
  const th = 'text-left pt-2 pb-4 font-bold'
  const cell = 'pt-2 pb-4'
  const num = 'font-english pt-2 pb-4 text-left'

  return (
    <div
      ref={ref}
      className="w-[210mm] min-h-[297mm] bg-white text-black p-8 box-border flex flex-col"
    >
      {/* A. Header */}
      <div className="flex justify-between items-start mb-6">
        <div>
          <h1 className="font-english text-lg font-bold mb-1">SCCDSA Booking</h1>
          <p className="text-lg font-bold">{t('SCCD Student Association Booking', '實踐媒傳系學會借用系統')}</p>
        </div>
        <div className="text-right">
          <h2 className="text-xl font-bold mb-1">{t('Receipt', '收據')}</h2>
          <p className="font-english text-lg font-bold">{receipt.rentalNumber}</p>
        </div>
      </div>

      {/* B. Info：送出時間、使用日期、使用者 */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div>
          <p className={label}>{t('Order Time', '送出時間')}</p>
          <p className="font-english text-sm font-bold">{formatOrderTime(receipt.createdAt)}</p>
          {receipt.itemsUpdatedAt && (
            <>
              <p className={`${label} mt-2`}>{t('Updated', '最後修改')}</p>
              <p className="font-english text-sm font-bold">{formatOrderTime(receipt.itemsUpdatedAt)}</p>
            </>
          )}
        </div>
        <div>
          <p className={label}>{t('Booking Date', '使用日期')}</p>
          <p className="font-english text-sm font-bold">{formatDateRange(receipt.rentalDates)}</p>
        </div>
        <div className="flex flex-col items-center">
          <div className="text-left w-fit">
            <p className={label}>{t('User', '使用者')}</p>
            <p className="font-chinese text-sm font-bold">{receipt.borrowerName}</p>
          </div>
        </div>
      </div>

      {/* 訂單種類、使用原因 */}
      <div className="grid grid-cols-2 gap-4 mb-8">
        <div>
          <p className={label}>{t('Order Type', '訂單種類')}</p>
          <p className="text-sm font-bold">
            {typeLabel}
            {receipt.asTeacher && paren(`${t('Teacher', '老師名義')}${t(': ', '：')}${receipt.teacher ?? ''}`)}
          </p>
        </div>
        <div>
          <p className={label}>{t('Reason', '使用原因')}</p>
          <p className="font-chinese text-sm font-bold text-black">{receipt.reason || '—'}</p>
        </div>
      </div>

      {/* C. Items Table：空間在上、設備在下 */}
      <div className="flex-1">
        <table className="w-full border-collapse mb-4">
          <thead>
            <tr>
              <th className="w-[60%] border-b border-gray-mid"><div className={th}>{t('Item', '項目')}</div></th>
              <th className="w-[20%] border-b border-gray-mid"><div className={th}>{t('Qty', '數量')}</div></th>
              <th className="w-[20%] border-b border-gray-mid"><div className={th}>{t('Deposit', '押金')}</div></th>
            </tr>
          </thead>
          <tbody>
            {spaceItems.length > 0 && (
              <tr><td colSpan={3} className="py-2 font-bold pt-4 text-sm">{t('Space', '空間')}</td></tr>
            )}
            {spaceItems.map((item, idx) => (
              <tr key={`space-${idx}`}>
                <td className="border-b border-gray-mid"><div className={cell}>{itemName(item.id, item.name)}</div></td>
                <td className="border-b border-gray-mid"><div className={num}>{item.quantity || 1}</div></td>
                <td className="border-b border-gray-mid"><div className={num}>NT$ {item.deposit.toLocaleString()}</div></td>
              </tr>
            ))}
            {equipmentItems.length > 0 && (
              <tr><td colSpan={3} className="py-2 font-bold pt-4 text-sm">{t('Equipment', '設備')}</td></tr>
            )}
            {/* 湊成的組合一列（押金以組計），其餘單件照列 */}
            {equipmentSets.sets.map(({ bundle, count }) => (
              <tr key={bundle.id}>
                <td className="border-b border-gray-mid">
                  <div className={cell}>
                    {t('Set: ', '組合：')}{itemName(bundle.id, bundle.name)}
                    {paren(bundle.items.map(c => {
                      const part = equipmentItems.find(i => i.id === c.equipmentId)
                      return `${part ? itemName(part.id, part.name) : ''} ×${c.quantity * count}${part?.days ? ` ${daysLabel(part.days, ', ')}` : ''}`
                    }).join(sep))}
                  </div>
                </td>
                <td className="border-b border-gray-mid"><div className={num}>{count}</div></td>
                <td className="border-b border-gray-mid"><div className={num}>NT$ {(bundle.deposit * count).toLocaleString()}</div></td>
              </tr>
            ))}
            {equipmentSets.loose.map((item, idx) => (
              <tr key={`equip-${idx}`}>
                <td className="border-b border-gray-mid">
                  <div className={cell}>
                    {itemName(item.id, item.name)}
                    {item.days && paren(daysLabel(item.days, sep))}
                    {item.pickupPending ? paren(t('To pick up', '待點交')) : item.changedAt ? paren(t('Changed', '已更動')) : ''}
                  </div>
                </td>
                <td className="border-b border-gray-mid"><div className={num}>{item.quantity || 1}</div></td>
                <td className="border-b border-gray-mid"><div className={num}>NT$ {(item.deposit * (item.quantity || 1)).toLocaleString()}</div></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="pt-6"></td>
              <td className="pt-6 text-left font-bold">{t('Total', '總押金')}</td>
              <td className="font-english pt-6 text-left font-normal">NT$ {receipt.totalDeposit.toLocaleString()}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* D. Footer：使用說明 */}
      <div className="mt-auto pt-4">
        <div className="flex justify-between items-end">
          <div className="w-[75%]">
            <h3 className="font-bold mb-2 text-xs">{t('User Guide', '使用說明')}</h3>
            <div className="text-xs space-y-1 text-black">
              {[
                t('Please bring this receipt to the SA during business hours to pay the deposit.', '請於營業時間內持本收據至系學會繳交押金。'),
                t('Cash payments only. No change given.', '僅接受現金，恕不找零。'),
                t('On the return date, please present this receipt to retrieve your deposit.', '歸還時請出示本收據以退還押金。'),
              ].map((line, i) => (
                <div key={i} className="flex gap-2">
                  <span className="font-english flex-shrink-0">{i + 1}.</span>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="text-right">
            <p className="font-english text-xs font-normal">page 1/1</p>
          </div>
        </div>
      </div>
    </div>
  )
})

/** 擷取收據元素 → A4 PDF 下載 */
export async function downloadReceiptPdf(el: HTMLElement, rentalNumber: string) {
  const pdf = await elementsToPdf([el])
  pdf.save(`SCCD_Receipt_${rentalNumber}.pdf`)
}

export default OrderReceipt
