package com.fas.data.entity;

import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.PunchType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;

/**
 * Thực thể Đơn giải trình công (DATA-BE-018 - excuse_requests, DTD-BE-009).
 *
 * <p>Đơn do nhân viên nộp cho một lượt chấm cụ thể (trong vòng 30 ngày) và được HR duyệt hoặc từ chối;
 * khi duyệt, dịch vụ xử lý sẽ điều chỉnh bản ghi điểm danh liên quan trong cùng giao dịch (FR-BE-014, FR-BE-015).
 */
@Entity
@Table(name = "excuse_requests")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ExcuseRequest {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Enumerated(EnumType.STRING)
    @Column(name = "excuse_type", nullable = false, length = 32)
    @Builder.Default
    private ExcuseType excuseType = ExcuseType.ADJUST_PUNCH;

    /** Bản ghi điểm danh mà đơn xin điều chỉnh; null khi đơn không gắn với lượt chấm nào. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "attendance_log_id")
    private AttendanceLog attendanceLog;

    @Column(name = "target_date")
    private LocalDate targetDate;

    @Enumerated(EnumType.STRING)
    @Column(name = "punch_type", nullable = false, length = 16)
    @Builder.Default
    private PunchType punchType = PunchType.CHECK_IN;

    @Column(nullable = false, length = 500)
    private String reason;

    /** Mốc thời gian điều chỉnh đề nghị (nhân viên nhập khi lượt chấm bị sai hoặc bị thiếu). */
    @Column(name = "requested_punch_timestamp")
    private Instant requestedPunchTimestamp;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    @Builder.Default
    private ExcuseRequestStatus status = ExcuseRequestStatus.PENDING;

    /** Người quyết định (HR/ADMIN); null khi đơn còn chờ xử lý. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "decided_by")
    private User decidedBy;

    @Column(name = "decided_at")
    private Instant decidedAt;

    @Column(name = "rejection_reason", length = 500)
    private String rejectionReason;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    protected void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        if (updatedAt == null) {
            updatedAt = now;
        }
        if (excuseType == null) {
            excuseType = ExcuseType.ADJUST_PUNCH;
        }
        if (punchType == null) {
            punchType = PunchType.CHECK_IN;
        }
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
