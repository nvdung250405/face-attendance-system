package com.fas.data.repository;

import com.fas.data.entity.ExcuseRequest;
import com.fas.data.enums.ExcuseRequestStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;

/**
 * Spring Data JPA Repository cho thực thể ExcuseRequest (DATA-BE-018 - excuse_requests).
 */
@Repository
public interface ExcuseRequestRepository extends JpaRepository<ExcuseRequest, Long> {

    /** Đơn của chính một nhân viên (FR-BE-014), mới nhất trước. */
    Page<ExcuseRequest> findByUserId(Long userId, Pageable pageable);

    /** Danh sách đơn theo trạng thái xử lý (FR-BE-015). */
    Page<ExcuseRequest> findByStatus(ExcuseRequestStatus status, Pageable pageable);

    /** Danh sách đơn của một nhân viên lọc theo trạng thái xử lý. */
    Page<ExcuseRequest> findByUserIdAndStatus(Long userId, ExcuseRequestStatus status, Pageable pageable);

    /** Kiểm tra một lượt chấm đã có đơn đang chờ xử lý hay chưa (tránh nộp trùng). */
    Optional<ExcuseRequest> findByAttendanceLogIdAndStatus(Long attendanceLogId, ExcuseRequestStatus status);

    /** Kiểm tra tồn tại đơn theo lượt chấm và trạng thái. */
    boolean existsByAttendanceLogIdAndStatus(Long attendanceLogId, ExcuseRequestStatus status);

    /** Đếm đơn giải trình theo trạng thái thuộc khoảng ngày của một kỳ công (FR-17). */
    @Query("SELECT COUNT(e) FROM ExcuseRequest e LEFT JOIN e.attendanceLog a "
            + "WHERE e.status = :status AND ("
            + "(e.targetDate IS NOT NULL AND e.targetDate >= :startDate AND e.targetDate <= :endDate) "
            + "OR (e.targetDate IS NULL AND a IS NOT NULL AND a.workDate >= :startDate AND a.workDate <= :endDate) "
            + "OR (e.targetDate IS NULL AND a IS NOT NULL AND a.workDate IS NULL "
            + "AND a.punchTimestamp >= :startInstant AND a.punchTimestamp < :endInstant))")
    long countByStatusInPeriod(
            @Param("status") ExcuseRequestStatus status,
            @Param("startDate") LocalDate startDate,
            @Param("endDate") LocalDate endDate,
            @Param("startInstant") Instant startInstant,
            @Param("endInstant") Instant endInstant);
}
