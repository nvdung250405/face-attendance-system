package com.fas.data.repository;

import com.fas.data.entity.Holiday;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;

/**
 * Spring Data JPA repository for {@link Holiday}.
 */
@Repository
public interface HolidayRepository extends JpaRepository<Holiday, Long> {

    List<Holiday> findByHolidayDateAndIsActiveTrue(LocalDate holidayDate);

    List<Holiday> findByHolidayDateBetweenAndIsActiveTrue(LocalDate startDate, LocalDate endDate);

    @Query("SELECT h FROM Holiday h WHERE h.isActive = true "
            + "AND h.holidayDate BETWEEN :startDate AND :endDate "
            + "AND (h.site IS NULL OR h.site.id = :siteId)")
    List<Holiday> findActiveForSiteInRange(
            @Param("siteId") Long siteId,
            @Param("startDate") LocalDate startDate,
            @Param("endDate") LocalDate endDate);

    boolean existsBySiteIsNullAndHolidayDateAndIsActiveTrue(LocalDate holidayDate);

    boolean existsBySiteIdAndHolidayDateAndIsActiveTrue(Long siteId, LocalDate holidayDate);
}
