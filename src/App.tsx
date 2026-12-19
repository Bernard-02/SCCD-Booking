/**
 * 主應用組件 + 路由設置
 */

import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { useCartSync } from './services/cartService'
import { prefetchSiteText } from './services/contentService'
import { prefetchDutyHours } from './services/ordersService'
import { DateSelectionProvider } from './contexts/DateSelectionContext'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute, { AdminOnly } from './components/AdminRoute'

// 首頁同步載入，避免初次進站出現載入畫面
import HomePage from './pages/HomePage'

// 其他頁面 lazy load，縮小 initial bundle
const EquipmentPage = lazy(() => import('./pages/EquipmentPage'))
const SpacePage = lazy(() => import('./pages/SpacePage'))
const RentalListPage = lazy(() => import('./pages/RentalListPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const BookingResourcesPage = lazy(() => import('./pages/BookingResourcesPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const AdminLayout = lazy(() => import('./components/layouts/AdminLayout'))
const AdminOrdersPage = lazy(() => import('./pages/AdminOrdersPage'))
const AdminHoursPage = lazy(() => import('./pages/AdminHoursPage'))
const AdminMembersPage = lazy(() => import('./pages/AdminMembersPage'))
const AdminEquipmentPage = lazy(() => import('./pages/AdminEquipmentPage'))
const AdminSpacesPage = lazy(() => import('./pages/AdminSpacesPage'))
const AdminSpaceMapPage = lazy(() => import('./pages/AdminSpaceMapPage'))
const AdminContentPage = lazy(() => import('./pages/AdminContentPage'))
const AdminNotificationsPage = lazy(() => import('./pages/AdminNotificationsPage'))

// 購物車與借用資訊跟帳號同步（services/cartService）
const CartSync = () => {
  useCartSync(useAuth().currentUser?.studentId)
  return null
}

function App() {
  // 後台可改的說明文字（使用教學、系學會、關於…）與營業時段開站就先抓（2026-12-18 Bernard：點 ⓘ 先出內建文字／「…」、再閃成真的）
  useEffect(() => { prefetchSiteText(); prefetchDutyHours() }, [])
  return (
    <>
      <AuthProvider>
        <CartSync />
        <DateSelectionProvider>
          <BrowserRouter>
            {/* 頁面還沒載好時不顯示「載入中」，就是黑底（body 的底色；Bernard 2026-11-29） */}
            <Suspense fallback={null}>
              <Routes>
                {/* 首頁 - 登入頁面 */}
                <Route path="/" element={<HomePage />} />


                {/* 租借流程 */}
                <Route path="/catalog" element={<BookingResourcesPage />} />
                <Route path="/equipment" element={<EquipmentPage />} />
                <Route path="/space" element={<SpacePage />} />
                <Route path="/cart" element={<RentalListPage />} />
                {/* 手機的通知（桌機是 Header 下拉面板） */}
                <Route path="/notifications" element={<NotificationsPage />} />

                {/* 用戶相關 */}
                <Route
                  path="/profile"
                  element={
                    <ProtectedRoute>
                      <ProfilePage />
                    </ProtectedRoute>
                  }
                />

                {/* 後台：側欄外框 + 各分區；值班三頁最高權限與學會成員都能用。設定裡的會員／設備／空間，學會成員看得到但不能改
                    （2026-11-14，頁面依 role 藏掉操作，寫入另有 RLS 擋）；營業時間、文字內容只有最高權限 */}
                <Route
                  path="/admin"
                  element={
                    <AdminRoute>
                      <AdminLayout />
                    </AdminRoute>
                  }
                >
                  {/* 總覽已拿掉（2026-10-24），/admin 直接進訂單 */}
                  <Route index element={<Navigate to="orders" replace />} />
                  <Route path="orders" element={<AdminOrdersPage />} />
                  <Route path="space-map" element={<AdminSpaceMapPage />} />
                  <Route path="notifications" element={<AdminNotificationsPage />} />
                  <Route path="members" element={<AdminMembersPage />} />
                  <Route path="equipment" element={<AdminEquipmentPage />} />
                  <Route path="spaces" element={<AdminSpacesPage />} />
                  <Route element={<AdminOnly />}>
                    <Route path="hours" element={<AdminHoursPage />} />
                    <Route path="content" element={<AdminContentPage />} />
                  </Route>
                </Route>

                {/* 404 重定向到首頁 */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </DateSelectionProvider>
      </AuthProvider>
    </>
  )
}

export default App
