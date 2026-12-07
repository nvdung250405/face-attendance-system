package com.fas.data.repository;

import com.fas.data.entity.ConsentWithdrawal;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Spring Data JPA Repository cho thực thể ConsentWithdrawal (DATA-BE-023 - consent_withdrawals).
 */
@Repository
public interface ConsentWithdrawalRepository extends JpaRepository<ConsentWithdrawal, Long> {

    Optional<ConsentWithdrawal> findFirstByUserIdOrderByWithdrawnAtDesc(Long userId);

    /** Các vết rút Consent đã tới hạn tiêu hủy dữ liệu sinh trắc nhưng chưa xử lý (FR-BE-022). */
    @EntityGraph(attributePaths = "user")
    List<ConsentWithdrawal> findByProcessedAtIsNullAndBiometricDisposalDueAtLessThanEqual(Instant threshold);

    @EntityGraph(attributePaths = "user")
    Page<ConsentWithdrawal> findByProcessedAtIsNullAndBiometricDisposalDueAtLessThanEqual(
            Instant threshold, Pageable pageable);

    List<ConsentWithdrawal> findByUserIdAndProcessedAtIsNull(Long userId);

    Page<ConsentWithdrawal> findAllByOrderByWithdrawnAtDesc(Pageable pageable);

    Page<ConsentWithdrawal> findByProcessedAtIsNullOrderByWithdrawnAtDesc(Pageable pageable);

    Page<ConsentWithdrawal> findByProcessedAtIsNotNullOrderByWithdrawnAtDesc(Pageable pageable);
}
