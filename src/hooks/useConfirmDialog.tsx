/**
 * useConfirmDialog Hook
 * 方便地使用 ConfirmDialog 組件
 */

import { useState, useCallback } from 'react'
import ConfirmDialog from '../components/common/ConfirmDialog'

interface ConfirmOptions {
  title: string
  titleEn?: string
  message: string
  messageEn?: string
  confirmText?: string
  confirmTextZh?: string
  cancelText?: string
  cancelTextZh?: string
  variant?: 'default' | 'danger'
}

export const useConfirmDialog = () => {
  const [isOpen, setIsOpen] = useState(false)
  const [options, setOptions] = useState<ConfirmOptions>({
    title: '',
    message: ''
  })
  const [resolver, setResolver] = useState<{
    resolve: (value: boolean) => void
  } | null>(null)

  const confirm = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    setOptions(opts)
    setIsOpen(true)

    return new Promise<boolean>((resolve) => {
      setResolver({ resolve })
    })
  }, [])

  const close = (value: boolean) => {
    setIsOpen(false)
    resolver?.resolve(value)
  }

  // 回傳元素不是元件：同一個 ConfirmDialog 一直掛著、只換 isOpen，父層重 render 不會卸載重掛（開的動畫重跑、看起來跳兩次）
  const confirmDialog = (
    <ConfirmDialog
      isOpen={isOpen}
      title={options.title}
      titleEn={options.titleEn}
      message={options.message}
      messageEn={options.messageEn}
      confirmText={options.confirmText}
      confirmTextZh={options.confirmTextZh}
      cancelText={options.cancelText}
      cancelTextZh={options.cancelTextZh}
      variant={options.variant}
      onConfirm={() => close(true)}
      onCancel={() => close(false)}
    />
  )

  return { confirm, confirmDialog }
}
