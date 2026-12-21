/**
 * Khung Bố cục Dùng chung cho các Màn hình Xác thực Công khai (UI-01).
 * Tái sử dụng Split-Screen Dark Navy (brand-dark-navy) trên Desktop và Header thu gọn trên Mobile.
 */

import React from 'react'

export interface AuthShellLayoutProps {
  children: React.ReactNode
}

export const AuthShellLayout: React.FC<AuthShellLayoutProps> = ({ children }) => {
  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-bg-app">
      {/* Cột Trái: Brand Dark Navy Workspace */}
      <div className="hidden md:flex md:w-1/2 bg-brand-dark-navy text-white p-8 md:p-12 flex-col justify-between">
        <div className="space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-navy-card border border-slate-700 text-brand-light-blue text-xs font-semibold tracking-wide">
            FAS ENTERPRISE SYSTEM
          </div>
          <p className="text-3xl md:text-4xl font-bold tracking-tight text-white leading-tight">
            Cổng Quản Trị &amp; Điểm Danh Nhận Diện Khuôn Mặt
          </p>
          <p className="text-slate-300 text-sm md:text-base leading-relaxed">
            Hệ thống chấm công tích hợp trạm chấm công thông minh, bảo vệ dữ liệu sinh trắc học và quản lý nhân sự tập trung.
          </p>
        </div>

        <div className="mt-8 pt-8 border-t border-slate-800 text-xs text-slate-400">
          Tuân thủ Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP
        </div>
      </div>

      {/* Cột Phải: Nội dung biểu mẫu xác thực */}
      <div className="w-full md:w-1/2 flex items-center justify-center p-4 sm:p-6 md:p-12 flex-1">
        <div className="w-full max-w-md bg-surface-card border border-border-subtle rounded-2xl shadow-sm p-6 sm:p-8 space-y-5">
          {/* Header thu gọn cho Mobile */}
          <div className="md:hidden flex items-center gap-2.5 pb-2 border-b border-border-subtle">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center font-black text-white text-xs shrink-0 shadow-sm ring-1 ring-indigo-400/30">
              FAS
            </div>
            <div>
              <div className="text-xs font-bold text-text-primary tracking-tight">
                FAS Enterprise System
              </div>
              <div className="text-[10px] text-text-muted">Cổng Quản Trị &amp; Điểm Danh</div>
            </div>
          </div>

          {children}
        </div>
      </div>
    </div>
  )
}
