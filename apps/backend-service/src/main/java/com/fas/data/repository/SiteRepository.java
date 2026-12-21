package com.fas.data.repository;

import com.fas.data.entity.Site;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * Spring Data JPA repository for {@link Site}.
 */
@Repository
public interface SiteRepository extends JpaRepository<Site, Long> {

    Optional<Site> findBySiteCode(String siteCode);

    Optional<Site> findTopBySiteCodeStartingWithOrderBySiteCodeDesc(String prefix);

    boolean existsBySiteCode(String siteCode);

    List<Site> findByIsActiveTrueOrderBySiteCodeAsc();

    Page<Site> findByIsActive(Boolean isActive, Pageable pageable);
}
