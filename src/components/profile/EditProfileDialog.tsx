/**
 * 修改個人資料對話框（密碼 / 手機號碼）
 * 密碼：由上層以目前密碼重新驗證後更新（Supabase Auth）；
 * 手機：由上層寫入 students 表（RPC update_my_phone）。
 * onConfirm 回傳結果，失敗時在對話框內顯示錯誤、不關閉。
 */

import { BTN, DIALOG_CTA, DIALOG_STACK, DIALOG_STACK_BTN } from '@/components/common/btn'
import CloseButton from '../common/CloseButton'
import React, { useState, useEffect } from 'react'
import { useDialogExit } from '@/hooks/useDialogExit'
import { useEscClose } from '@/hooks/useEscClose'
import { createPortal } from 'react-dom'
import { useT } from '../../stores/langStore'
import { useEnterConfirm } from '../../hooks/useEnterConfirm'

type EditMode = 'password' | 'phone'

// 錯誤訊息（雙語、簡短）
const ERRORS = {
  currentRequired: { en: 'Enter current password', zh: '請輸入目前密碼' },
  currentWrong: { en: 'Incorrect password', zh: '目前密碼錯誤' },
  tooShort: { en: 'Min. 8 characters', zh: '新密碼至少 8 個字元' },
  mismatch: { en: "Passwords don't match", zh: '兩次密碼不一致' },
  phoneInvalid: { en: 'Invalid phone number', zh: '手機號碼格式錯誤' },
  saveFailed: { en: 'Save failed, try again', zh: '儲存失敗，請再試一次' }
}

interface EditConfirmResult {
  ok: boolean
  // 密碼模式：目前密碼錯誤時 wrongCurrent = true；其他失敗給 message
  wrongCurrent?: boolean
  message?: { en: string; zh: string }
}

interface EditProfileDialogProps {
  isOpen: boolean
  mode: EditMode
  currentPhone?: string
  /** 標題下方的說明（清單頁送出前要求先填手機時用） */
  hint?: { en: string; zh: string }
  onConfirm: (value: string, currentPassword?: string) => Promise<EditConfirmResult>
  onCancel: () => void
}

const EditProfileDialog: React.FC<EditProfileDialogProps> = ({
  isOpen,
  mode,
  currentPhone = '',
  hint,
  onConfirm,
  onCancel
}) => {
  const t = useT()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<{ en: string; zh: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // 開啟時重置欄位
  useEffect(() => {
    if (isOpen) {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPhone(currentPhone)
      setError(null)
    }
  }, [isOpen, currentPhone, mode])

  useEscClose(isOpen, onCancel, true) // Esc 關閉＋鎖背景捲動

  useEnterConfirm(isOpen, () => void handleSubmit(), !submitting)

  const exitRef = useDialogExit() // 關掉時播反向動畫

  if (!isOpen) return null

  const isPassword = mode === 'password'

  const handleSubmit = async () => {
    if (submitting) return

    if (isPassword) {
      if (!currentPassword) return setError(ERRORS.currentRequired)
      if (newPassword.length < 8) return setError(ERRORS.tooShort)
      if (newPassword !== confirmPassword) return setError(ERRORS.mismatch)

      setSubmitting(true)
      const result = await onConfirm(newPassword, currentPassword)
      setSubmitting(false)
      if (!result.ok) {
        setError(result.wrongCurrent ? ERRORS.currentWrong : (result.message ?? ERRORS.saveFailed))
      }
    } else {
      if (!/^09\d{8}$/.test(phone)) return setError(ERRORS.phoneInvalid)

      setSubmitting(true)
      const result = await onConfirm(phone)
      setSubmitting(false)
      if (!result.ok) {
        setError(result.message ?? ERRORS.saveFailed)
      }
    }
  }

  const inputClass =
    'w-full px-3 py-2 bg-gray-darker border border-gray-mid text-white text-xs focus:outline-none focus:border-white rounded-lg'
  const labelClass = 'block mb-2 text-xs text-gray-light'

  return createPortal(
    <div
      ref={exitRef}
      className="dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
      onClick={onCancel}
    >
      <div
        className="dialog-box relative bg-gray-darker border-[1.5px] border-gray-mid max-w-md w-full mx-4 flex flex-col rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 手機內距 16px（同 ConfirmDialog，2026-12-25 Bernard） */}
        <CloseButton onClick={onCancel} label={t('Close', '關閉')} className="absolute top-6 right-6 max-md:top-3.5 max-md:right-4" />
        {/* 標題 */}
        <div className="px-6 pt-6 pr-14 max-md:pl-4 max-md:pt-4 max-md:pr-12">
          <h2 className="font-english text-sm text-white font-normal">
            {isPassword ? t('Change Password', '修改密碼') : currentPhone ? t('Change Phone', '修改手機號碼') : t('Phone Number', '填寫手機號碼')}
          </h2>
          {hint && <p className="mt-2 text-xs text-gray-light leading-relaxed">{t(hint.en, hint.zh)}</p>}
        </div>

        {/* 表單 */}
        <div className="px-6 pt-4 pb-6 max-md:px-4 max-md:pb-4 space-y-4">
          {isPassword ? (
            <>
              <div>
                <label className={labelClass}>
                  <span>{t('Current Password', '目前密碼')}</span>
                  <span className="text-error ml-1">*</span>
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={`${inputClass} font-english`}
                  placeholder={t('Current password', '請輸入目前密碼')}
                />
              </div>
              <div>
                <label className={labelClass}>
                  <span>{t('New Password', '新密碼')}</span>
                  <span className="text-error ml-1">*</span>
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={`${inputClass} font-english`}
                  placeholder={t('At least 8 characters', '至少 8 個字元')}
                />
              </div>
              <div>
                <label className={labelClass}>
                  <span>{t('Confirm New Password', '確認新密碼')}</span>
                  <span className="text-error ml-1">*</span>
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={`${inputClass} font-english`}
                  placeholder={t('Enter the new password again', '再次輸入新密碼')}
                />
              </div>
            </>
          ) : (
            <div>
              <label className={labelClass}>
                <span>{t('Phone Number', '手機號碼')}</span>
                <span className="text-error ml-1">*</span>
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`${inputClass} font-english`}
                placeholder="09xxxxxxxx"
                inputMode="numeric"
                autoFocus
              />
            </div>
          )}

          {error && (
            <p className="text-2xs text-error">
              {t(error.en, error.zh)}
            </p>
          )}

        </div>

        {/* 按鈕（沒有橫線、儲存是實心鈕） */}
        <div className={`px-6 pb-6 max-md:px-4 max-md:pb-2 flex justify-end items-center gap-6 ${DIALOG_STACK}`}>
          <button
            onClick={onCancel}
            className={`text-gray-light ${BTN} ${DIALOG_STACK_BTN}`}
          >
            <span className="font-english text-xs">
              {t('Cancel', '取消')}
            </span>
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className={`${DIALOG_CTA} bg-white ${BTN} ${DIALOG_STACK_BTN}`}
          >
            <span className="font-english text-xs">
              {t('Save', '儲存')}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default EditProfileDialog
