/**
 * 受保護的路由組件
 * 需要登入才能訪問的頁面使用此組件包裝
 */

import React from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

interface ProtectedRouteProps {
  children: React.ReactNode
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth()

  // 正在載入認證狀態時，顯示載入畫面
  if (isLoading) {
    return (
      <div className="bg-black text-white min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="text-lg font-english mb-4">(LOADING...)</div>
          <div className="text-xs text-gray-light">正在驗證登入狀態</div>
        </div>
      </div>
    )
  }

  // 未登入時導去登入頁。不帶 redirect_url：登入後一律進首頁（型錄），不回到上次停的頁面（2026-11-19 定）；
  // 會帶 redirect_url 的只剩訪客按加入清單（useCart.loginPath，要回原頁還原選取）與後台到期
  if (!isAuthenticated) {
    return <Navigate to="/" replace />
  }

  // 已登入，顯示受保護的內容
  return <>{children}</>
}

export default ProtectedRoute
