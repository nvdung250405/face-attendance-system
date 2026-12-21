package com.fas.service;

import com.fas.api.dto.holiday.HolidayRequest;
import com.fas.api.dto.holiday.HolidayResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Holiday;
import com.fas.data.entity.Site;
import com.fas.data.repository.HolidayRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.service.audit.AuditService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Service managing company-wide and site-specific holidays with locked payroll period guards.
 */
@Service
public class HolidayService {

    private final HolidayRepository holidayRepository;
    private final SiteRepository siteRepository;
    private final PayrollPeriodService payrollPeriodService;
    private final AuditService auditService;

    @Autowired
    public HolidayService(
            HolidayRepository holidayRepository,
            SiteRepository siteRepository,
            PayrollPeriodService payrollPeriodService,
            AuditService auditService) {
        this.holidayRepository = holidayRepository;
        this.siteRepository = siteRepository;
        this.payrollPeriodService = payrollPeriodService;
        this.auditService = auditService;
    }

    public HolidayService(
            HolidayRepository holidayRepository,
            SiteRepository siteRepository,
            PayrollPeriodService payrollPeriodService) {
        this(holidayRepository, siteRepository, payrollPeriodService, null);
    }

    /**
     * Lists active holidays optionally filtered by calendar year and site.
     */
    @Transactional(readOnly = true)
    public List<HolidayResponse> listHolidays(Integer year, Long siteId) {
        return holidayRepository.findAll(Sort.by(Sort.Direction.ASC, "holidayDate")).stream()
                .filter(h -> Boolean.TRUE.equals(h.getIsActive()))
                .filter(h -> year == null || h.getHolidayDate().getYear() == year)
                .filter(h -> siteId == null || h.getSite() == null || siteId.equals(h.getSite().getId()))
                .map(HolidayResponse::fromEntity)
                .toList();
    }

    /**
     * Creates a new holiday (global when siteId is null, or site-specific).
     */
    @Transactional
    public HolidayResponse createHoliday(HolidayRequest request) {
        payrollPeriodService.assertPeriodNotLocked(request.holidayDate());
        Site site = resolveSite(request.siteId());
        boolean isActive = request.isActive() == null || request.isActive();

        if (isActive) {
            assertNoDuplicateHoliday(request.siteId(), request.holidayDate());
        }

        Holiday holiday = Holiday.builder()
                .site(site)
                .holidayDate(request.holidayDate())
                .name(request.name().trim())
                .isActive(isActive)
                .build();

        Holiday saved = holidayRepository.save(holiday);
        recordAudit("CREATE_HOLIDAY", saved.getId(), null, toAuditState(saved));
        return HolidayResponse.fromEntity(saved);
    }

    /**
     * Updates an existing holiday if neither original nor target payroll period is locked.
     */
    @Transactional
    public HolidayResponse updateHoliday(Long id, HolidayRequest request) {
        Holiday holiday = findHolidayById(id);
        Map<String, Object> beforeState = toAuditState(holiday);

        payrollPeriodService.assertPeriodNotLocked(holiday.getHolidayDate());
        payrollPeriodService.assertPeriodNotLocked(request.holidayDate());

        Site site = resolveSite(request.siteId());
        boolean targetActive = request.isActive() != null ? request.isActive() : Boolean.TRUE.equals(holiday.getIsActive());

        Long existingSiteId = holiday.getSite() != null ? holiday.getSite().getId() : null;
        boolean scopeChanged = !Objects.equals(existingSiteId, request.siteId())
                || !holiday.getHolidayDate().equals(request.holidayDate());
        if (targetActive && (scopeChanged || !Boolean.TRUE.equals(holiday.getIsActive()))) {
            assertNoDuplicateHoliday(request.siteId(), request.holidayDate());
        }

        holiday.setSite(site);
        holiday.setHolidayDate(request.holidayDate());
        holiday.setName(request.name().trim());
        if (request.isActive() != null) {
            holiday.setIsActive(request.isActive());
        }

        Holiday saved = holidayRepository.save(holiday);
        recordAudit("UPDATE_HOLIDAY", saved.getId(), beforeState, toAuditState(saved));
        return HolidayResponse.fromEntity(saved);
    }

    /**
     * Deactivates a holiday if its payroll period is not locked.
     */
    @Transactional
    public void deleteHoliday(Long id) {
        Holiday holiday = findHolidayById(id);
        payrollPeriodService.assertPeriodNotLocked(holiday.getHolidayDate());

        Map<String, Object> beforeState = toAuditState(holiday);
        holiday.setIsActive(false);
        Holiday saved = holidayRepository.save(holiday);
        recordAudit("DELETE_HOLIDAY", saved.getId(), beforeState, toAuditState(saved));
    }

    private void assertNoDuplicateHoliday(Long siteId, LocalDate holidayDate) {
        boolean exists = siteId == null
                ? holidayRepository.existsBySiteIsNullAndHolidayDateAndIsActiveTrue(holidayDate)
                : holidayRepository.existsBySiteIdAndHolidayDateAndIsActiveTrue(siteId, holidayDate);
        if (exists) {
            throw new ApiException(
                    ApiErrorCode.CONFLICT,
                    "Ngày lễ đã tồn tại cho ngày " + holidayDate);
        }
    }

    private Holiday findHolidayById(Long id) {
        return holidayRepository.findById(id)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy ngày lễ ID=" + id));
    }

    private Site resolveSite(Long siteId) {
        if (siteId == null) {
            return null;
        }
        return siteRepository.findById(siteId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy cơ sở ID=" + siteId));
    }

    private void recordAudit(String action, Long id, Object beforeState, Object afterState) {
        if (auditService != null) {
            auditService.logAudit(action, "HOLIDAY", String.valueOf(id), beforeState, afterState, false);
        }
    }

    private Map<String, Object> toAuditState(Holiday holiday) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", holiday.getId());
        map.put("siteId", holiday.getSite() != null ? holiday.getSite().getId() : null);
        map.put("holidayDate", holiday.getHolidayDate() != null ? holiday.getHolidayDate().toString() : null);
        map.put("name", holiday.getName());
        map.put("isActive", holiday.getIsActive());
        return map;
    }
}
