package com.fas.data.repository;

import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.enums.OfflineSyncConflictStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Spring Data JPA repository for {@link OfflineSyncConflict}.
 */
@Repository
public interface OfflineSyncConflictRepository extends JpaRepository<OfflineSyncConflict, Long> {

    Optional<OfflineSyncConflict> findByKioskIdAndLocalRecordId(String kioskId, String localRecordId);

    Page<OfflineSyncConflict> findByStatus(OfflineSyncConflictStatus status, Pageable pageable);

    Page<OfflineSyncConflict> findByKioskIdAndStatus(
            String kioskId,
            OfflineSyncConflictStatus status,
            Pageable pageable);

    @Query("SELECT c FROM OfflineSyncConflict c WHERE c.kiosk.id = :kioskId "
            + "AND c.status <> :openStatus AND c.resolvedAt > :cursor "
            + "ORDER BY c.resolvedAt ASC")
    List<OfflineSyncConflict> findResolvedAfterCursor(
            @Param("kioskId") String kioskId,
            @Param("openStatus") OfflineSyncConflictStatus openStatus,
            @Param("cursor") Instant cursor);

    long countByKioskIdAndStatus(String kioskId, OfflineSyncConflictStatus status);

    @Query("SELECT c.kiosk.id, COUNT(c) FROM OfflineSyncConflict c "
            + "WHERE c.status = :status GROUP BY c.kiosk.id")
    List<Object[]> countGroupedByKioskIdAndStatus(@Param("status") OfflineSyncConflictStatus status);

    @Query("SELECT COUNT(c) FROM OfflineSyncConflict c WHERE c.status = :status "
            + "AND c.punchTimestamp >= :startInstant AND c.punchTimestamp < :endInstant")
    long countByStatusAndPunchTimestampRange(
            @Param("status") OfflineSyncConflictStatus status,
            @Param("startInstant") Instant startInstant,
            @Param("endInstant") Instant endInstant);
}
