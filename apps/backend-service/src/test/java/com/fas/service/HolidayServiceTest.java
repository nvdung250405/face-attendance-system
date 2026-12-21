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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Sort;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class HolidayServiceTest {

    @Mock
    private HolidayRepository holidayRepository;

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private PayrollPeriodService payrollPeriodService;

    @Mock
    private AuditService auditService;

    private HolidayService holidayService;

    @BeforeEach
    void setUp() {
        holidayService = new HolidayService(holidayRepository, siteRepository, payrollPeriodService, auditService);
    }

    @Test
    @DisplayName("listHolidays returns global and site-specific holidays filtered by year and siteId")
    void listHolidays_FiltersByYearAndSite() {
        Site site1 = Site.builder().id(1L).siteCode("S1").build();
        Site site2 = Site.builder().id(2L).siteCode("S2").build();
        Holiday global = Holiday.builder().id(1L).site(null)
                .holidayDate(LocalDate.of(2026, 1, 1)).name("New Year").isActive(true).build();
        Holiday s1Holiday = Holiday.builder().id(2L).site(site1)
                .holidayDate(LocalDate.of(2026, 4, 30)).name("S1 Day").isActive(true).build();
        Holiday s2Holiday = Holiday.builder().id(3L).site(site2)
                .holidayDate(LocalDate.of(2026, 5, 1)).name("S2 Day").isActive(true).build();

        when(holidayRepository.findAll(any(Sort.class))).thenReturn(List.of(global, s1Holiday, s2Holiday));

        List<HolidayResponse> result = holidayService.listHolidays(2026, 1L);

        assertThat(result).hasSize(2);
        assertThat(result).extracting(HolidayResponse::name).containsExactly("New Year", "S1 Day");
    }

    @Test
    @DisplayName("createHoliday creates global holiday when siteId is null")
    void createHoliday_Global_Success() {
        LocalDate date = LocalDate.of(2026, 9, 2);
        HolidayRequest request = new HolidayRequest(null, date, "Quốc khánh", true);
        when(holidayRepository.existsBySiteIsNullAndHolidayDateAndIsActiveTrue(date)).thenReturn(false);
        when(holidayRepository.save(any(Holiday.class))).thenAnswer(inv -> {
            Holiday h = inv.getArgument(0);
            h.setId(5L);
            return h;
        });

        HolidayResponse response = holidayService.createHoliday(request);

        assertThat(response.id()).isEqualTo(5L);
        assertThat(response.siteId()).isNull();
        verify(payrollPeriodService).assertPeriodNotLocked(date);
    }

    @Test
    @DisplayName("createHoliday throws 409 PERIOD_LOCKED when month is locked")
    void createHoliday_PeriodLocked_ThrowsConflict() {
        LocalDate date = LocalDate.of(2026, 1, 1);
        doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Locked"))
                .when(payrollPeriodService).assertPeriodNotLocked(date);

        assertThatThrownBy(() -> holidayService.createHoliday(new HolidayRequest(null, date, "Tết", true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.PERIOD_LOCKED));
        verify(holidayRepository, never()).save(any());
    }

    @Test
    @DisplayName("deleteHoliday deactivates holiday after checking period lock")
    void deleteHoliday_Success() {
        LocalDate date = LocalDate.of(2026, 9, 2);
        Holiday holiday = Holiday.builder().id(5L).holidayDate(date).name("Quốc khánh").isActive(true).build();
        when(holidayRepository.findById(5L)).thenReturn(Optional.of(holiday));
        when(holidayRepository.save(any(Holiday.class))).thenAnswer(inv -> inv.getArgument(0));

        holidayService.deleteHoliday(5L);

        assertThat(holiday.getIsActive()).isFalse();
        verify(payrollPeriodService).assertPeriodNotLocked(date);
        verify(holidayRepository).save(holiday);
        verify(auditService).logAudit(eq("DELETE_HOLIDAY"), eq("HOLIDAY"), eq("5"), any(), any(), eq(false));
    }

    @Test
    @DisplayName("listHolidays with null filters returns all active holidays across years and sites")
    void listHolidays_NullFilters_ReturnsAllActive() {
        Site site1 = Site.builder().id(1L).siteCode("S1").build();
        Holiday active2025 = Holiday.builder().id(1L).site(null)
                .holidayDate(LocalDate.of(2025, 1, 1)).name("2025 NY").isActive(true).build();
        Holiday active2026 = Holiday.builder().id(2L).site(site1)
                .holidayDate(LocalDate.of(2026, 4, 30)).name("S1 Day").isActive(true).build();
        Holiday inactive = Holiday.builder().id(3L).site(null)
                .holidayDate(LocalDate.of(2026, 5, 1)).name("Inactive").isActive(false).build();

        when(holidayRepository.findAll(any(Sort.class))).thenReturn(List.of(active2025, active2026, inactive));

        List<HolidayResponse> all = holidayService.listHolidays(null, null);
        assertThat(all).extracting(HolidayResponse::name).containsExactly("2025 NY", "S1 Day");

        List<HolidayResponse> yearOnly = holidayService.listHolidays(2026, null);
        assertThat(yearOnly).extracting(HolidayResponse::name).containsExactly("S1 Day");
    }

    @Test
    @DisplayName("createHoliday creates site-specific holiday and audits")
    void createHoliday_SiteSpecific_Success() {
        LocalDate date = LocalDate.of(2026, 4, 30);
        Site site = Site.builder().id(10L).siteCode("S10").build();
        HolidayRequest request = new HolidayRequest(10L, date, "  Giải phóng miền Nam  ", null);

        when(siteRepository.findById(10L)).thenReturn(Optional.of(site));
        when(holidayRepository.existsBySiteIdAndHolidayDateAndIsActiveTrue(10L, date)).thenReturn(false);
        when(holidayRepository.save(any(Holiday.class))).thenAnswer(inv -> {
            Holiday h = inv.getArgument(0);
            h.setId(20L);
            return h;
        });

        HolidayResponse response = holidayService.createHoliday(request);

        assertThat(response.id()).isEqualTo(20L);
        assertThat(response.siteId()).isEqualTo(10L);
        assertThat(response.name()).isEqualTo("Giải phóng miền Nam");
        assertThat(response.isActive()).isTrue();
        verify(auditService).logAudit(eq("CREATE_HOLIDAY"), eq("HOLIDAY"), eq("20"), isNull(), any(), eq(false));
    }

    @Test
    @DisplayName("createHoliday throws 404 when site does not exist")
    void createHoliday_SiteNotFound_Throws404() {
        LocalDate date = LocalDate.of(2026, 4, 30);
        when(siteRepository.findById(99L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> holidayService.createHoliday(new HolidayRequest(99L, date, "Holiday", true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        verify(holidayRepository, never()).save(any());
    }

    @Test
    @DisplayName("createHoliday throws 409 CONFLICT when global or site holiday already exists")
    void createHoliday_Duplicate_ThrowsConflict() {
        LocalDate date = LocalDate.of(2026, 1, 1);
        when(holidayRepository.existsBySiteIsNullAndHolidayDateAndIsActiveTrue(date)).thenReturn(true);

        assertThatThrownBy(() -> holidayService.createHoliday(new HolidayRequest(null, date, "Tết", true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.CONFLICT));

        Site site = Site.builder().id(2L).siteCode("S2").build();
        when(siteRepository.findById(2L)).thenReturn(Optional.of(site));
        when(holidayRepository.existsBySiteIdAndHolidayDateAndIsActiveTrue(2L, date)).thenReturn(true);

        assertThatThrownBy(() -> holidayService.createHoliday(new HolidayRequest(2L, date, "Tết S2", true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("createHoliday skips duplicate check when isActive is false and works without AuditService")
    void createHoliday_InactiveAndNoAuditService_Success() {
        HolidayService serviceNoAudit = new HolidayService(holidayRepository, siteRepository, payrollPeriodService);
        LocalDate date = LocalDate.of(2026, 8, 15);
        when(holidayRepository.save(any(Holiday.class))).thenAnswer(inv -> {
            Holiday h = inv.getArgument(0);
            h.setId(30L);
            return h;
        });

        HolidayResponse response = serviceNoAudit.createHoliday(new HolidayRequest(null, date, "Draft", false));

        assertThat(response.isActive()).isFalse();
        verify(holidayRepository, never()).existsBySiteIsNullAndHolidayDateAndIsActiveTrue(any());
        verify(auditService, never()).logAudit(anyString(), anyString(), anyString(), any(), any(), anyBoolean());
    }

    @Test
    @DisplayName("updateHoliday succeeds when scope changes and no conflict exists")
    void updateHoliday_ScopeChanged_Success() {
        LocalDate oldDate = LocalDate.of(2026, 3, 10);
        LocalDate newDate = LocalDate.of(2026, 3, 11);
        Site newSite = Site.builder().id(5L).siteCode("S5").build();
        Holiday existing = Holiday.builder().id(7L).site(null).holidayDate(oldDate).name("Old").isActive(true).build();

        when(holidayRepository.findById(7L)).thenReturn(Optional.of(existing));
        when(siteRepository.findById(5L)).thenReturn(Optional.of(newSite));
        when(holidayRepository.existsBySiteIdAndHolidayDateAndIsActiveTrue(5L, newDate)).thenReturn(false);
        when(holidayRepository.save(any(Holiday.class))).thenAnswer(inv -> inv.getArgument(0));

        HolidayResponse response = holidayService.updateHoliday(7L, new HolidayRequest(5L, newDate, "  Updated  ", true));

        assertThat(response.siteId()).isEqualTo(5L);
        assertThat(response.holidayDate()).isEqualTo(newDate);
        assertThat(response.name()).isEqualTo("Updated");
        verify(payrollPeriodService).assertPeriodNotLocked(oldDate);
        verify(payrollPeriodService).assertPeriodNotLocked(newDate);
        verify(auditService).logAudit(eq("UPDATE_HOLIDAY"), eq("HOLIDAY"), eq("7"), any(), any(), eq(false));
    }

    @Test
    @DisplayName("updateHoliday skips duplicate check when scope unchanged and already active, checks on reactivation")
    void updateHoliday_UnchangedScopeAndReactivation() {
        LocalDate date = LocalDate.of(2026, 6, 1);
        Site site = Site.builder().id(3L).siteCode("S3").build();
        Holiday active = Holiday.builder().id(8L).site(site).holidayDate(date).name("Children Day").isActive(true).build();

        when(holidayRepository.findById(8L)).thenReturn(Optional.of(active));
        when(siteRepository.findById(3L)).thenReturn(Optional.of(site));
        when(holidayRepository.save(any(Holiday.class))).thenAnswer(inv -> inv.getArgument(0));

        HolidayResponse res = holidayService.updateHoliday(8L, new HolidayRequest(3L, date, "Renamed", null));
        assertThat(res.name()).isEqualTo("Renamed");
        assertThat(res.isActive()).isTrue();
        verify(holidayRepository, never()).existsBySiteIdAndHolidayDateAndIsActiveTrue(any(), any());

        Holiday inactive = Holiday.builder().id(9L).site(null).holidayDate(date).name("Old").isActive(false).build();
        when(holidayRepository.findById(9L)).thenReturn(Optional.of(inactive));
        when(holidayRepository.existsBySiteIsNullAndHolidayDateAndIsActiveTrue(date)).thenReturn(true);

        assertThatThrownBy(() -> holidayService.updateHoliday(9L, new HolidayRequest(null, date, "Reactivate", true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("updateHoliday throws 404 when holiday not found or 409 when period locked")
    void updateHoliday_NotFoundAndPeriodLocked() {
        when(holidayRepository.findById(404L)).thenReturn(Optional.empty());
        HolidayRequest req = new HolidayRequest(null, LocalDate.of(2026, 7, 1), "Name", true);

        assertThatThrownBy(() -> holidayService.updateHoliday(404L, req))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

        LocalDate lockedDate = LocalDate.of(2026, 2, 1);
        Holiday holiday = Holiday.builder().id(11L).holidayDate(lockedDate).name("Tết").isActive(true).build();
        when(holidayRepository.findById(11L)).thenReturn(Optional.of(holiday));
        doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Locked"))
                .when(payrollPeriodService).assertPeriodNotLocked(lockedDate);

        assertThatThrownBy(() -> holidayService.updateHoliday(11L, req))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.PERIOD_LOCKED));
        verify(holidayRepository, never()).save(any());
    }

    @Test
    @DisplayName("deleteHoliday throws 404 when holiday not found and 409 when period locked")
    void deleteHoliday_NotFoundAndLocked() {
        when(holidayRepository.findById(404L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> holidayService.deleteHoliday(404L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

        LocalDate date = LocalDate.of(2026, 1, 1);
        Holiday holiday = Holiday.builder().id(12L).holidayDate(date).name("NY").isActive(true).build();
        when(holidayRepository.findById(12L)).thenReturn(Optional.of(holiday));
        doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Locked"))
                .when(payrollPeriodService).assertPeriodNotLocked(date);

        assertThatThrownBy(() -> holidayService.deleteHoliday(12L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.PERIOD_LOCKED));
        verify(holidayRepository, never()).save(any());
    }
}
