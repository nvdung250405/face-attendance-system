package com.fas.api.dto.event;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.OffsetDateTime;

/**
 * Sự kiện cập nhật trạng thái trực tuyến/ngoại tuyến của trạm Kiosk phát sóng trên topic STOMP
 * {@code /topic/kiosk-status}.
 *
 * @param kioskId    mã định danh trạm Kiosk
 * @param status     trạng thái kết nối ({@code ONLINE} hoặc {@code OFFLINE})
 * @param lastPingAt mốc thời gian nhịp tim gần nhất theo ISO-8601
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record KioskStatusEvent(
        String kioskId,
        String status,
        OffsetDateTime lastPingAt) {

    public static final String STATUS_ONLINE = "ONLINE";
    public static final String STATUS_OFFLINE = "OFFLINE";
}
