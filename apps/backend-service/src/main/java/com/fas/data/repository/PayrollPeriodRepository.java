package com.fas.data.repository;

import com.fas.data.entity.PayrollPeriod;
import com.fas.data.enums.PayrollPeriodStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;

/**
 * Spring Data JPA Repository cho thực thể PayrollPeriod (DATA-BE-021 - payroll_periods).
 */
@Repository
public interface PayrollPeriodRepository extends JpaRepository<PayrollPeriod, Long> {

    Optional<PayrollPeriod> findByPeriodYearAndPeriodMonth(Integer periodYear, Integer periodMonth);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("SELECT pp FROM PayrollPeriod pp WHERE pp.periodYear = :periodYear AND pp.periodMonth = :periodMonth")
    Optional<PayrollPeriod> findForShareByPeriodYearAndPeriodMonth(
            @Param("periodYear") Integer periodYear,
            @Param("periodMonth") Integer periodMonth);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT pp FROM PayrollPeriod pp WHERE pp.periodYear = :periodYear AND pp.periodMonth = :periodMonth")
    Optional<PayrollPeriod> findForUpdateByPeriodYearAndPeriodMonth(
            @Param("periodYear") Integer periodYear,
            @Param("periodMonth") Integer periodMonth);

    Page<PayrollPeriod> findByPeriodYear(Integer periodYear, Pageable pageable);

    Page<PayrollPeriod> findByStatus(PayrollPeriodStatus status, Pageable pageable);
}
