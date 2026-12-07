package com.fas.data.repository;

import com.fas.data.entity.DataSubjectRequest;
import com.fas.data.enums.DataSubjectRequestStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;

/**
 * Spring Data JPA Repository cho thực thể DataSubjectRequest (DATA-BE-024 - data_subject_requests).
 */
@Repository
public interface DataSubjectRequestRepository extends JpaRepository<DataSubjectRequest, Long> {

    Page<DataSubjectRequest> findByUserId(Long userId, Pageable pageable);

    Page<DataSubjectRequest> findByStatus(DataSubjectRequestStatus status, Pageable pageable);

    @Query("SELECT dsr FROM DataSubjectRequest dsr "
            + "WHERE dsr.status IN (com.fas.data.enums.DataSubjectRequestStatus.RECEIVED, "
            + "com.fas.data.enums.DataSubjectRequestStatus.IN_PROGRESS) "
            + "AND dsr.dueAt IS NOT NULL AND dsr.dueAt <= :threshold")
    List<DataSubjectRequest> findPendingApproachingSla(@Param("threshold") Instant threshold);
}
