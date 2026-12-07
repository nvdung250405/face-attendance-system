package com.fas.api.controller;

import com.fas.api.dto.holiday.HolidayRequest;
import com.fas.api.dto.holiday.HolidayResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.service.HolidayService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.LocalDate;
import java.util.List;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class HolidayControllerTest {

    private MockMvc mockMvc;
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private HolidayService holidayService;

    @InjectMocks
    private HolidayController holidayController;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(holidayController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/admin/holidays returns unwrapped list")
    void listHolidays_Returns200() throws Exception {
        when(holidayService.listHolidays(2026, 1L)).thenReturn(List.of(
                new HolidayResponse(1L, null, LocalDate.of(2026, 9, 2), "Quốc khánh", true)));

        mockMvc.perform(get("/api/v1/admin/holidays")
                        .param("year", "2026")
                        .param("siteId", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name").value("Quốc khánh"));
    }

    @Test
    @DisplayName("POST /api/v1/admin/holidays returns 201 Created")
    void createHoliday_Returns201() throws Exception {
        HolidayRequest request = new HolidayRequest(null, LocalDate.of(2026, 9, 2), "Quốc khánh", true);
        when(holidayService.createHoliday(any(HolidayRequest.class)))
                .thenReturn(new HolidayResponse(1L, null, LocalDate.of(2026, 9, 2), "Quốc khánh", true));

        mockMvc.perform(post("/api/v1/admin/holidays")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(1));
    }

    @Test
    @DisplayName("PUT /api/v1/admin/holidays/{id} returns 409 PERIOD_LOCKED when locked")
    void updateHoliday_LockedPeriod_Returns409() throws Exception {
        HolidayRequest request = new HolidayRequest(1L, LocalDate.of(2026, 1, 1), "Tết", true);
        when(holidayService.updateHoliday(eq(1L), any(HolidayRequest.class)))
                .thenThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Locked"));

        mockMvc.perform(put("/api/v1/admin/holidays/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PERIOD_LOCKED"));
    }

    @Test
    @DisplayName("DELETE /api/v1/admin/holidays/{id} returns 204 No Content")
    void deleteHoliday_Returns204() throws Exception {
        doNothing().when(holidayService).deleteHoliday(1L);

        mockMvc.perform(delete("/api/v1/admin/holidays/1"))
                .andExpect(status().isNoContent());
    }

    @Test
    @DisplayName("DELETE /api/v1/admin/holidays/{id} returns 409 PERIOD_LOCKED when locked")
    void deleteHoliday_Locked_Returns409() throws Exception {
        doThrow(new ApiException(ApiErrorCode.PERIOD_LOCKED, "Locked")).when(holidayService).deleteHoliday(1L);

        mockMvc.perform(delete("/api/v1/admin/holidays/1"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PERIOD_LOCKED"));
    }
}
