package com.fas.data.repository;

import com.fas.data.entity.Department;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * Spring Data JPA repository for {@link Department}.
 */
@Repository
public interface DepartmentRepository extends JpaRepository<Department, Long> {

    Optional<Department> findByDepartmentCode(String departmentCode);

    Optional<Department> findTopByDepartmentCodeStartingWithOrderByDepartmentCodeDesc(String prefix);

    boolean existsByDepartmentCode(String departmentCode);

    List<Department> findBySiteIdAndIsActiveTrueOrderByDepartmentCodeAsc(Long siteId);

    Page<Department> findBySiteId(Long siteId, Pageable pageable);
}
