package com.fas.data.repository;

import com.fas.data.entity.LeaveRecord;
import com.fas.data.enums.LeaveStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;

/**
 * Spring Data JPA repository for {@link LeaveRecord}.
 */
@Repository
public interface LeaveRecordRepository extends JpaRepository<LeaveRecord, Long> {

    Page<LeaveRecord> findByUserId(Long userId, Pageable pageable);

    Page<LeaveRecord> findByStatus(LeaveStatus status, Pageable pageable);

    @Query("SELECT lr FROM LeaveRecord lr WHERE lr.user.id = :userId "
            + "AND lr.status = :status "
            + "AND lr.startDate <= :endDate AND lr.endDate >= :startDate")
    List<LeaveRecord> findOverlappingLeaves(
            @Param("userId") Long userId,
            @Param("status") LeaveStatus status,
            @Param("startDate") LocalDate startDate,
            @Param("endDate") LocalDate endDate);

    boolean existsByUserIdAndStatusAndStartDateLessThanEqualAndEndDateGreaterThanEqual(
            Long userId,
            LeaveStatus status,
            LocalDate date1,
            LocalDate date2);
}
