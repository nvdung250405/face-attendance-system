"""Module máy khách HTTP REST (KioskHttpClient) tuân thủ OpenAPI v1.0 & RFC 9457.

# Implements: FR-02, FR-03, FR-04, FR-05, FR-06, FR-07, FR-20 | Ref: ADR-0001, ADR-0002, ADR-0005
"""

from __future__ import annotations

import email.utils
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx
import numpy as np

from config.logger import get_logger
from config.settings import _normalize_backend_api_url, settings, validate_https_backend_url

logger = get_logger("http_client")

_NON_RETRYABLE_STATUS_CODES = frozenset({400, 401, 403, 404, 409, 422, 423})


@dataclass(frozen=True)
class ProblemDetail:
    """Biểu diễn chuẩn RFC 9457 ProblemDetails (application/problem+json)."""

    status: int | None
    code: str
    detail: str
    title: str = ""
    type_uri: str = ""
    instance: str = ""
    timestamp: str = ""
    invalid_params: tuple[dict[str, str], ...] = ()
    correlation_id: str | None = None


def _parse_json_dict(resp: httpx.Response) -> dict[str, Any]:
    """Phân tích JSON body phản hồi HTTP an toàn thành dict."""
    if not resp.text:
        return {}
    try:
        data = resp.json()
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _unwrap_data(body: dict[str, Any], expected_keys: tuple[str, ...] = ()) -> dict[str, Any]:
    """Đọc payload JSON chuẩn (unwrapped), giữ fallback `.get("data")` chỉ khi migrating."""
    if not isinstance(body, dict):
        return {}
    if expected_keys and any(k in body for k in expected_keys):
        return body
    nested = body.get("data")
    if isinstance(nested, dict):
        return nested
    return body


def parse_problem_detail(resp: httpx.Response, default_detail: str = "") -> ProblemDetail:
    """Phân tích phản hồi lỗi RFC 9457 `ProblemDetails` từ backend."""
    body = _parse_json_dict(resp)
    raw_invalid = body.get("invalidParams") or []
    invalid_params: list[dict[str, str]] = []
    if isinstance(raw_invalid, list):
        for item in raw_invalid:
            if isinstance(item, dict):
                invalid_params.append(
                    {
                        "field": str(item.get("field") or ""),
                        "reason": str(item.get("reason") or item.get("message") or ""),
                    }
                )

    raw_status = body.get("status")
    try:
        status = int(raw_status) if raw_status is not None else resp.status_code
    except (TypeError, ValueError):
        status = resp.status_code

    detail = (
        body.get("detail")
        or body.get("message")
        or body.get("title")
        or default_detail
        or f"HTTP {resp.status_code}"
    )
    corr_id = body.get("correlationId") or resp.headers.get("X-Correlation-Id")
    return ProblemDetail(
        status=status,
        code=str(body.get("code") or "").strip(),
        detail=str(detail),
        title=str(body.get("title") or ""),
        type_uri=str(body.get("type") or ""),
        instance=str(body.get("instance") or ""),
        timestamp=str(body.get("timestamp") or ""),
        invalid_params=tuple(invalid_params),
        correlation_id=str(corr_id) if corr_id else None,
    )


def _extract_error_message(err: dict[str, Any], default: str) -> str:
    """Trích xuất thông điệp lỗi theo chuẩn RFC 9457 ('detail') với fallback sang 'message'."""
    msg = err.get("detail") or err.get("message") or err.get("title")
    return str(msg) if msg else default


def parse_sync_batch_response(raw_body: dict[str, Any]) -> dict[str, Any]:
    """Chuẩn hóa phản hồi `POST /api/v1/kiosk/sync-batch` (OpenAPI + migration fallback).

    Xử lý an toàn `failedLocalIds` chứa object `KioskSyncFailedItem` mà không ép `int(dict)`.
    """
    data = _unwrap_data(
        raw_body,
        expected_keys=("syncedLocalIds", "failedLocalIds", "acceptedCount", "failedRecords"),
    )

    raw_synced = data.get("syncedLocalIds") or []
    synced_ids = [str(item) for item in raw_synced if item is not None and str(item).strip()]

    raw_failed = data.get("failedLocalIds") or data.get("failedRecords") or []
    default_reason = str(data.get("errorReason") or "REJECTED_BY_BACKEND")
    failed_items: list[dict[str, str]] = []
    failed_records: list[dict[str, str]] = []

    for entry in raw_failed:
        if isinstance(entry, dict):
            local_id = str(
                entry.get("localRecordId")
                or entry.get("localQueueId")
                or entry.get("localId")
                or entry.get("id")
                or ""
            ).strip()
            failure_code = str(entry.get("failureCode") or entry.get("code") or "REJECTED").strip()
            failure_detail = str(
                entry.get("failureDetail")
                or entry.get("reason")
                or entry.get("detail")
                or entry.get("message")
                or failure_code
                or default_reason
            ).strip()
        else:
            local_id = str(entry).strip()
            failure_code = "REJECTED"
            failure_detail = default_reason

        if not local_id:
            continue

        failed_items.append(
            {
                "localRecordId": local_id,
                "failureCode": failure_code,
                "failureDetail": failure_detail,
            }
        )
        failed_records.append(
            {
                "localRecordId": local_id,
                "reason": failure_detail,
                "failureCode": failure_code,
                "failureDetail": failure_detail,
            }
        )

    raw_accepted = data.get("acceptedCount")
    if raw_accepted is None:
        raw_accepted = data.get("syncedCount")
    accepted_count = int(raw_accepted) if raw_accepted is not None else len(synced_ids)

    return {
        "syncedCount": accepted_count,
        "acceptedCount": accepted_count,
        "syncedLocalIds": synced_ids,
        "failedLocalIds": failed_items,
        "failedRecords": failed_records,
    }


class KioskNetworkError(Exception):
    """Lỗi mạng tạm thời (timeout, mất kết nối, lỗi máy chủ 5xx) - có thể retry."""

    retryable: bool = True

    def __init__(
        self,
        message: str,
        status_code: int | None = None,
        problem: ProblemDetail | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.problem = problem
        self.code = problem.code if problem else "NETWORK_ERROR"


class KioskUnauthorizedError(Exception):
    """Lỗi xác thực trạm Kiosk (401/403 KIOSK_UNAUTHORIZED) - KHÔNG retry."""

    retryable: bool = False

    def __init__(
        self,
        message: str,
        code: str = "KIOSK_UNAUTHORIZED",
        status_code: int = 401,
        problem: ProblemDetail | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.problem = problem


class KioskValidationError(Exception):
    """Lỗi dữ liệu đầu vào hoặc quy tắc nghiệp vụ không hợp lệ (400/422) - KHÔNG retry."""

    retryable: bool = False

    def __init__(
        self,
        message: str,
        code: str = "VALIDATION_FAILED",
        invalid_params: tuple[dict[str, str], ...] = (),
        problem: ProblemDetail | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.invalid_params = list(invalid_params)
        self.problem = problem


class KioskConflictError(Exception):
    """Lỗi xung đột trạng thái nghiệp vụ (409 Conflict) - KHÔNG retry."""

    retryable: bool = False

    def __init__(
        self,
        message: str = "",
        code: str = "CONFLICT",
        problem: ProblemDetail | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.problem = problem


class KioskCooldownConflict(KioskConflictError):
    """Lỗi trùng lặp điểm danh trong cửa sổ Cooldown 120s (409 COOLDOWN_ACTIVE)."""

    def __init__(
        self,
        message: str = "",
        code: str = "COOLDOWN_ACTIVE",
        problem: ProblemDetail | None = None,
    ) -> None:
        super().__init__(message, code=code, problem=problem)


class KioskOtpError(Exception):
    """Lỗi xác thực mã OTP kích hoạt (không hợp lệ, đã hết hạn, đã dùng, khóa OTP)."""

    retryable: bool = False

    def __init__(
        self,
        message: str,
        code: str = "OTP_INVALID",
        problem: ProblemDetail | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.problem = problem
        self.invalid_params = list(problem.invalid_params) if problem else []


class KioskPinError(Exception):
    """Lỗi xác thực mã PIN dự phòng (sai mã PIN, mã PIN bị khóa)."""

    retryable: bool = False

    def __init__(
        self,
        message: str,
        code: str = "PIN_INVALID",
        locked_until: str | None = None,
        problem: ProblemDetail | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.locked_until = locked_until
        self.problem = problem
        self.invalid_params = list(problem.invalid_params) if problem else []


class KioskHttpClient:
    """Đóng gói httpx.Client gọi 10 endpoint Kiosk OpenAPI v1.0 kèm Correlation-Id & RFC 9457."""

    def __init__(
        self,
        base_url: str | None = None,
        kiosk_id: str | None = None,
        secret_token: str | None = None,
        timeout: float = 3.0,
        client: httpx.Client | None = None,
        clock: Callable[[], float] | None = None,
        monotonic_fn: Callable[[], float] | None = None,
        sleep_fn: Callable[[float], None] | None = None,
        max_retries: int = 0,
        retry_backoff_base: float = 0.2,
    ) -> None:
        """Khởi tạo KioskHttpClient với tùy chọn tiêm `clock` và `monotonic_fn`."""
        self.base_url: str = _normalize_backend_api_url(base_url or settings.backend_url)
        validate_https_backend_url(self.base_url, settings.is_production)
        self.kiosk_id: str = kiosk_id or settings.kiosk_id
        self.secret_token: str = secret_token or settings.kiosk_secret_token
        self.timeout: float = timeout
        self.clock_drift_offset: float = 0.0
        self.clock_skew_ms: int = 0

        self._clock: Callable[[], float] = clock if clock is not None else time.time
        self._monotonic: Callable[[], float] = (
            monotonic_fn if monotonic_fn is not None else time.monotonic
        )
        self._sleep: Callable[[float], None] = sleep_fn if sleep_fn is not None else time.sleep
        self.max_retries: int = max(0, int(max_retries))
        self.retry_backoff_base: float = max(0.0, float(retry_backoff_base))

        self._custom_client = client
        self._internal_client: httpx.Client | None = None

    def _get_headers(
        self,
        idempotency_key: str | None = None,
        correlation_id: str | None = None,
    ) -> dict[str, str]:
        """Tạo header chuẩn cho mọi request Kiosk (`X-Kiosk-Id`, `X-Kiosk-Secret`, `X-Correlation-Id`)."""
        headers = {
            "Content-Type": "application/json; charset=UTF-8",
            "X-Kiosk-Id": self.kiosk_id,
            "X-Kiosk-Secret": self.secret_token,
            "X-Correlation-Id": correlation_id or str(uuid.uuid4()),
        }
        if idempotency_key:
            headers["Idempotency-Key"] = str(idempotency_key)
        return headers

    def _get_client(self) -> httpx.Client:
        """Lấy client hiện hành hoặc khởi tạo client mới với connection pooling."""
        if self._custom_client is not None:
            return self._custom_client
        if self._internal_client is None or self._internal_client.is_closed:
            self._internal_client = httpx.Client(timeout=self.timeout)
        return self._internal_client

    def _check_clock_drift(self, response: httpx.Response) -> None:
        """Phân tích HTTP Date header từ phản hồi backend và cập nhật độ lệch đồng hồ."""
        date_header = response.headers.get("Date") if hasattr(response, "headers") else None
        if not date_header:
            return
        try:
            server_time = email.utils.parsedate_to_datetime(date_header)
            if server_time.tzinfo is None:
                server_time = server_time.replace(tzinfo=UTC)
            local_time = datetime.fromtimestamp(self._clock(), tz=UTC)
            drift = (local_time - server_time).total_seconds()
            self.clock_drift_offset = drift
            self.clock_skew_ms = int(round(drift * 1000.0))
            if abs(drift) > 5.0:
                logger.warning(
                    "CẢNH BÁO: Lệch đồng hồ Kiosk và Server vượt ngưỡng 5.0s (độ lệch: %.2fs). "
                    "Kiosk UTC: %s, Server UTC: %s",
                    drift,
                    local_time.isoformat(),
                    server_time.isoformat(),
                )
        except Exception as exc:
            logger.debug("Lỗi phân tích cú pháp HTTP Date header: %s", exc)

    def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        idempotency_key: str | None = None,
        timeout: float | None = None,
    ) -> httpx.Response:
        """Thực thi HTTP request với `X-Correlation-Id` và retry có giới hạn CHỈ cho 5xx/mạng."""
        url = f"{self.base_url}{path}"
        req_timeout = self.timeout if timeout is None else timeout
        client = self._get_client()

        for attempt in range(self.max_retries + 1):
            headers = self._get_headers(idempotency_key=idempotency_key)
            start_mono = self._monotonic()
            try:
                resp = client.request(
                    method=method,
                    url=url,
                    json=json_body,
                    params=params,
                    headers=headers,
                    timeout=req_timeout,
                )
                self._check_clock_drift(resp)
            except (httpx.RequestError, httpx.TimeoutException) as exc:
                if attempt < self.max_retries:
                    delay = min(self.retry_backoff_base * (2**attempt), 2.0)
                    logger.debug(
                        "Retry %s %s sau %.2fs (lỗi mạng lần %d): %s",
                        method,
                        path,
                        delay,
                        attempt + 1,
                        exc,
                    )
                    self._sleep(delay)
                    continue
                raise KioskNetworkError(str(exc)) from exc

            if resp.status_code >= 500:
                problem = parse_problem_detail(resp, f"HTTP {resp.status_code}")
                if attempt < self.max_retries:
                    delay = min(self.retry_backoff_base * (2**attempt), 2.0)
                    logger.debug(
                        "Retry %s %s sau %.2fs (HTTP %d lần %d)",
                        method,
                        path,
                        delay,
                        resp.status_code,
                        attempt + 1,
                    )
                    self._sleep(delay)
                    continue
                raise KioskNetworkError(
                    f"HTTP {resp.status_code}: {problem.detail}",
                    status_code=resp.status_code,
                    problem=problem,
                )

            _ = self._monotonic() - start_mono
            return resp

        raise KioskNetworkError(f"Hết số lần thử lại cho {method} {path}")

    def _raise_for_non_2xx(self, resp: httpx.Response, default_msg: str = "") -> None:
        """Phân tách lỗi không retry (401/403, 400/422, 409) theo chuẩn RFC 9457."""
        problem = parse_problem_detail(resp, default_msg)
        if resp.status_code in (401, 403):
            raise KioskUnauthorizedError(
                problem.detail or f"Trạm {self.kiosk_id} không được phép truy cập.",
                code=problem.code or "KIOSK_UNAUTHORIZED",
                status_code=resp.status_code,
                problem=problem,
            )
        if resp.status_code in (400, 422):
            raise KioskValidationError(
                problem.detail or "Dữ liệu đầu vào không hợp lệ.",
                code=problem.code or "VALIDATION_FAILED",
                invalid_params=problem.invalid_params,
                problem=problem,
            )
        if resp.status_code == 409:
            code = problem.code or "CONFLICT"
            if code == "COOLDOWN_ACTIVE":
                raise KioskCooldownConflict(problem.detail, code=code, problem=problem)
            raise KioskConflictError(problem.detail, code=code, problem=problem)
        raise KioskNetworkError(
            f"HTTP {resp.status_code}: {problem.detail}",
            status_code=resp.status_code,
            problem=problem,
        )

    def close(self) -> None:
        """Đóng kết nối client nội bộ an toàn."""
        if self._internal_client is not None and not self._internal_client.is_closed:
            try:
                self._internal_client.close()
            except Exception as exc:
                logger.debug("Lỗi khi đóng client HTTP nội bộ: %s", exc)
            self._internal_client = None

    def health(self) -> dict[str, Any]:
        """Kiểm tra trạng thái sức khỏe và giờ máy chủ (`GET /api/v1/kiosk/health`)."""
        resp = self._request("GET", "/kiosk/health")
        if resp.status_code not in (200, 204):
            self._raise_for_non_2xx(resp, "Kiểm tra sức khỏe backend thất bại")
        body = _parse_json_dict(resp)
        data = _unwrap_data(body, expected_keys=("status", "serverTime"))
        return {
            "status": str(data.get("status") or ("UP" if resp.status_code in (200, 204) else "")),
            "serverTime": data.get("serverTime"),
        }

    def is_healthy(self, raise_on_unauthorized: bool = False) -> bool:
        """Trả về True nếu `GET /api/v1/kiosk/health` phản hồi sẵn sàng (`UP`)."""
        try:
            res = self.health()
            status = str(res.get("status") or "").upper()
            return status in ("UP", "OK", "HEALTHY", "ONLINE", "")
        except KioskUnauthorizedError:
            if raise_on_unauthorized:
                raise
            return False
        except KioskNetworkError as exc:
            logger.debug("Kiểm tra /kiosk/health không thành công: %s", exc)
            return False

    def check_health(self) -> bool:
        """Kiểm tra độ sẵn sàng của backend qua endpoint chuẩn `/kiosk/health`."""
        return self.is_healthy(raise_on_unauthorized=False)

    def ping(
        self,
        app_version: str = "1.0.0",
        dlq_count: int = 0,
        clock_skew_ms: int | None = None,
        dlq_resolution_cursor: str | None = None,
    ) -> dict[str, Any]:
        """Gửi tín hiệu nhịp tim Kiosk lên backend (`POST /api/v1/kiosk/ping`)."""
        payload: dict[str, Any] = {
            "appVersion": app_version,
            "dlqCount": max(0, int(dlq_count)),
            "clockSkewMs": self.clock_skew_ms if clock_skew_ms is None else int(clock_skew_ms),
            "dlqResolutionCursor": dlq_resolution_cursor,
        }
        resp = self._request("POST", "/kiosk/ping", json_body=payload)
        if resp.status_code not in (200, 204):
            self._raise_for_non_2xx(resp, "Lỗi phản hồi khi ping")
        body = _parse_json_dict(resp)
        data = _unwrap_data(
            body,
            expected_keys=(
                "offlineCacheTtlHours",
                "serverTime",
                "resolvedLocalIds",
                "nextDlqCursor",
            ),
        )
        next_cursor = data.get("nextDlqCursor")
        if next_cursor is None:
            next_cursor = data.get("nextCursor")
        resolved_ids = [str(x) for x in (data.get("resolvedLocalIds") or []) if x is not None]
        result = dict(data)
        result.setdefault("offlineCacheTtlHours", settings.offline_cache_ttl_hours)
        result["resolvedLocalIds"] = resolved_ids
        result["nextDlqCursor"] = next_cursor
        result.pop("nextCursor", None)
        return result

    def fetch_gallery(self) -> dict[str, Any]:
        """Tải toàn bộ tập mẫu sinh trắc học 512D phân vùng theo Site (`GET /api/v1/kiosk/gallery`)."""
        resp = self._request("GET", "/kiosk/gallery")
        if resp.status_code != 200:
            self._raise_for_non_2xx(resp, "Không thể tải danh mục khuôn mặt")
        body = _parse_json_dict(resp)
        data = _unwrap_data(
            body,
            expected_keys=("siteId", "watermark", "offlineCacheTtlHours", "templates"),
        )
        raw_templates = data.get("templates")
        if raw_templates is None:
            raw_templates = data.get("items") or []

        normalized_templates: list[dict[str, Any]] = []
        for item in raw_templates:
            if not isinstance(item, dict):
                continue
            uid = item.get("userId") if item.get("userId") is not None else item.get("employeeId")
            vec = item.get("vector") if item.get("vector") is not None else item.get("vector512")
            normalized_templates.append(
                {
                    "userId": int(uid) if uid is not None else 0,
                    "employeeCode": str(item.get("employeeCode") or ""),
                    "fullName": str(item.get("fullName") or ""),
                    "poseType": str(item.get("poseType") or item.get("pose_type") or "FRONTAL"),
                    "vector": vec if vec is not None else [],
                }
            )

        watermark = data.get("watermark")
        if watermark is None:
            watermark = data.get("galleryVersion")

        result = {
            "siteId": int(data["siteId"]) if data.get("siteId") is not None else None,
            "watermark": int(watermark) if watermark is not None else 0,
            "offlineCacheTtlHours": int(
                data.get("offlineCacheTtlHours") or settings.offline_cache_ttl_hours
            ),
            "templates": normalized_templates,
        }
        logger.info(
            "fetch_gallery thành công: site_id=%s, watermark=%s, templates=%d",
            result["siteId"],
            result["watermark"],
            len(normalized_templates),
        )
        return result

    def fetch_pin_verifiers(self) -> dict[str, Any]:
        """Tải kho xác thực PIN ngoại tuyến gắn thiết bị (`GET /api/v1/kiosk/pin-verifiers`)."""
        resp = self._request("GET", "/kiosk/pin-verifiers")
        if resp.status_code != 200:
            self._raise_for_non_2xx(resp, "Không thể tải bộ xác thực PIN ngoại tuyến")
        body = _parse_json_dict(resp)
        data = _unwrap_data(
            body,
            expected_keys=("siteId", "watermark", "offlineCacheTtlHours", "verifiers"),
        )
        verifiers: list[dict[str, Any]] = []
        for item in data.get("verifiers") or []:
            if not isinstance(item, dict):
                continue
            verifiers.append(
                {
                    "userId": int(item["userId"]),
                    "employeeCode": str(item.get("employeeCode") or ""),
                    "fullName": str(item.get("fullName") or ""),
                    "userPinSalt": str(item.get("userPinSalt") or ""),
                    "kioskVerifier": str(item.get("kioskVerifier") or ""),
                    "verifierPinUpdatedAt": str(item.get("verifierPinUpdatedAt") or ""),
                    "pinLockedUntil": item.get("pinLockedUntil"),
                }
            )

        return {
            "siteId": int(data["siteId"]) if data.get("siteId") is not None else None,
            "watermark": int(data.get("watermark") or 0),
            "offlineCacheTtlHours": int(
                data.get("offlineCacheTtlHours") or settings.offline_cache_ttl_hours
            ),
            "verifiers": verifiers,
        }

    def fetch_dlq_resolutions(
        self,
        since: str | None = None,
        *,
        dlq_resolution_cursor: str | None = None,
    ) -> dict[str, Any]:
        """Truy vấn danh sách localRecordId DLQ đã được giải tỏa (`GET /api/v1/kiosk/dlq-resolutions`)."""
        cursor = dlq_resolution_cursor if dlq_resolution_cursor is not None else since
        params = {"dlqResolutionCursor": cursor} if cursor is not None else None
        resp = self._request("GET", "/kiosk/dlq-resolutions", params=params)
        if resp.status_code != 200:
            self._raise_for_non_2xx(resp, "Không thể tải danh sách giải tỏa DLQ")
        body = _parse_json_dict(resp)
        data = _unwrap_data(
            body,
            expected_keys=("resolvedLocalIds", "nextDlqCursor", "nextCursor"),
        )
        next_cursor = data.get("nextDlqCursor")
        if next_cursor is None:
            next_cursor = data.get("nextCursor")
        resolved_ids = [str(x) for x in (data.get("resolvedLocalIds") or []) if x is not None]
        return {
            "resolvedLocalIds": resolved_ids,
            "nextDlqCursor": next_cursor,
        }

    def send_punch(
        self,
        user_id: int | None = None,
        punch_timestamp: str | None = None,
        capture_source: str = "KIOSK_FACE",
        similarity_score: float | None = None,
        liveness_score: float | None = None,
        idempotency_key: str | None = None,
        *,
        employee_id: int | None = None,
        verification_method: str | None = None,
        confidence_score: float | None = None,
    ) -> dict[str, Any]:
        """Gửi lượt chấm công khuôn mặt trực tuyến (`POST /api/v1/kiosk/punch`)."""
        resolved_uid = user_id if user_id is not None else employee_id
        if resolved_uid is None:
            raise ValueError("user_id is required")

        _ = verification_method  # giữ chữ ký tương thích ngược
        resolved_similarity = similarity_score if similarity_score is not None else confidence_score
        p_time = punch_timestamp or datetime.fromtimestamp(self._clock(), tz=UTC).isoformat()

        payload: dict[str, Any] = {
            "userId": int(resolved_uid),
            "punchTimestamp": p_time,
            "captureSource": capture_source or "KIOSK_FACE",
        }
        if resolved_similarity is not None:
            payload["similarityScore"] = float(resolved_similarity)
        if liveness_score is not None:
            payload["livenessScore"] = float(liveness_score)

        idem_key = idempotency_key or str(uuid.uuid4())
        resp = self._request("POST", "/kiosk/punch", json_body=payload, idempotency_key=idem_key)
        if resp.status_code == 200:
            body = _parse_json_dict(resp)
            data = _unwrap_data(body, expected_keys=("attendanceLogId", "userId", "punchType"))
            logger.info(
                "send_punch thành công: user_id=%d, score=%s",
                int(resolved_uid),
                resolved_similarity,
            )
            return data

        if resp.status_code == 409:
            problem = parse_problem_detail(resp, "Nhân viên đang trong thời gian Cooldown")
            code = problem.code or "COOLDOWN_ACTIVE"
            logger.warning("send_punch gặp 409 Conflict (%s): %s", code, problem.detail)
            if code == "PERIOD_LOCKED":
                raise KioskConflictError(problem.detail, code=code, problem=problem)
            raise KioskCooldownConflict(problem.detail, code=code, problem=problem)

        self._raise_for_non_2xx(resp, "Gửi điểm danh thất bại")
        return {}

    def verify_pin(
        self,
        employee_code: str,
        pin: str,
        punch_timestamp: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        """Xác thực PIN 6 số trực tuyến và chấm công (`POST /api/v1/kiosk/verify-pin`)."""
        p_time = punch_timestamp or datetime.fromtimestamp(self._clock(), tz=UTC).isoformat()
        payload = {
            "employeeCode": employee_code,
            "pin": pin,
            "punchTimestamp": p_time,
        }
        idem_key = idempotency_key or str(uuid.uuid4())
        resp = self._request(
            "POST",
            "/kiosk/verify-pin",
            json_body=payload,
            idempotency_key=idem_key,
        )
        if resp.status_code == 200:
            body = _parse_json_dict(resp)
            data = _unwrap_data(body, expected_keys=("attendanceLogId", "userId", "punchType"))
            logger.info("verify_pin thành công cho mã NV: %s", employee_code)
            return data

        problem = parse_problem_detail(resp)
        if resp.status_code == 400:
            code = problem.code or "VALIDATION_FAILED"
            if code == "PIN_INVALID":
                raise KioskPinError(
                    problem.detail or "Mã PIN không chính xác",
                    code=code,
                    problem=problem,
                )
            raise KioskValidationError(
                problem.detail or "Dữ liệu xác thực PIN không hợp lệ",
                code=code,
                invalid_params=problem.invalid_params,
                problem=problem,
            )

        if resp.status_code in (401, 403):
            if problem.code == "PIN_INVALID":
                raise KioskPinError(
                    problem.detail or "Mã PIN không chính xác",
                    code="PIN_INVALID",
                    problem=problem,
                )
            raise KioskUnauthorizedError(
                problem.detail or "Trạm Kiosk không được xác thực",
                code=problem.code or "KIOSK_UNAUTHORIZED",
                status_code=resp.status_code,
                problem=problem,
            )

        if resp.status_code == 409:
            code = problem.code or "COOLDOWN_ACTIVE"
            if code == "COOLDOWN_ACTIVE":
                raise KioskCooldownConflict(problem.detail, code=code, problem=problem)
            raise KioskConflictError(problem.detail, code=code, problem=problem)

        if resp.status_code == 423:
            raw_body = _parse_json_dict(resp)
            nested = raw_body.get("data") if isinstance(raw_body.get("data"), dict) else {}
            locked_until = raw_body.get("lockedUntil") or nested.get("lockedUntil")
            raise KioskPinError(
                problem.detail or "Mã PIN đang bị khóa do nhập sai nhiều lần",
                code=problem.code or "PIN_LOCKED",
                locked_until=str(locked_until) if locked_until else None,
                problem=problem,
            )

        self._raise_for_non_2xx(resp, "Xác thực PIN thất bại")
        return {}

    def verify_otp(self, otp: str) -> dict[str, Any]:
        """Xác minh OTP 6 chữ số để mở phiên đăng ký khuôn mặt (`POST /api/v1/kiosk/verify-otp`)."""
        resp = self._request("POST", "/kiosk/verify-otp", json_body={"otp": otp})
        if resp.status_code == 200:
            body = _parse_json_dict(resp)
            data = _unwrap_data(
                body,
                expected_keys=("sessionToken", "enrollmentSessionId", "userId", "sessionPurpose"),
            )
            logger.info(
                "verify_otp thành công: enrollment_session_id=%s, purpose=%s",
                data.get("enrollmentSessionId", ""),
                data.get("sessionPurpose", ""),
            )
            return data

        problem = parse_problem_detail(resp)
        if resp.status_code in (401, 403):
            raise KioskUnauthorizedError(
                problem.detail or "Trạm Kiosk không có quyền xác thực OTP",
                code=problem.code or "KIOSK_UNAUTHORIZED",
                status_code=resp.status_code,
                problem=problem,
            )
        if resp.status_code in (400, 404):
            raise KioskOtpError(
                problem.detail or "Mã OTP không chính xác hoặc đã hết hạn",
                code=problem.code or "OTP_INVALID",
                problem=problem,
            )
        if resp.status_code == 409:
            raise KioskOtpError(
                problem.detail or "Mã OTP này đã được sử dụng",
                code=problem.code or "OTP_ALREADY_USED",
                problem=problem,
            )
        if resp.status_code == 423:
            raise KioskOtpError(
                problem.detail or "Xác thực OTP tạm khóa do thử sai quá nhiều lần",
                code=problem.code or "OTP_LOCKED",
                problem=problem,
            )

        self._raise_for_non_2xx(resp, "Xác thực OTP thất bại")
        return {}

    def enroll_face(
        self,
        session_token: str,
        vectors: list[dict[str, Any]] | None = None,
        *,
        otp: str | None = None,
        vector512: list[float] | np.ndarray | None = None,
        templates: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Nạp 3 vector 512D đa tư thế lên backend (`POST /api/v1/kiosk/enroll-face`)."""
        # Tương thích ngược nếu caller truyền positional `(otp, session_token, ...)`
        if isinstance(vectors, str):
            _ = otp
            session_token = vectors
            vectors = None

        raw_items = vectors if vectors is not None else templates
        normalized_vectors: list[dict[str, Any]] = []

        if raw_items is not None:
            if len(raw_items) != 3:
                raise ValueError(
                    "templates/vectors bắt buộc phải có đúng 3 phần tử (FRONTAL, LEFT_TILT, RIGHT_TILT)"
                )
            for item in raw_items:
                if not isinstance(item, dict):
                    raise ValueError("Mỗi phần tử vector đăng ký phải là dict hợp lệ")
                raw_vec = (
                    item.get("vector") if item.get("vector") is not None else item.get("vector512")
                )
                flat_vec = np.asarray(raw_vec, dtype=np.float32).flatten()
                if flat_vec.shape[0] != 512:
                    raise ValueError(
                        f"Vector phải có đúng 512 chiều, hiện tại: {flat_vec.shape[0]}D"
                    )
                norm = float(np.linalg.norm(flat_vec))
                if norm > 1e-6:
                    flat_vec = flat_vec / norm
                pose = str(item.get("poseType") or item.get("pose_type") or "FRONTAL").upper()
                normalized_vectors.append({"poseType": pose, "vector": flat_vec.tolist()})
        elif vector512 is not None:
            flat_vec = np.asarray(vector512, dtype=np.float32).flatten()
            if flat_vec.shape[0] != 512:
                raise ValueError(f"Vector phải có đúng 512 chiều, hiện tại: {flat_vec.shape[0]}D")
            norm = float(np.linalg.norm(flat_vec))
            if norm > 1e-6:
                flat_vec = flat_vec / norm
            vec_list = flat_vec.tolist()
            normalized_vectors = [
                {"poseType": pose, "vector": vec_list}
                for pose in ("FRONTAL", "LEFT_TILT", "RIGHT_TILT")
            ]
        else:
            raise ValueError("Cần cung cấp ít nhất vectors, templates hoặc vector512")

        payload = {
            "sessionToken": session_token,
            "vectors": normalized_vectors,
        }
        resp = self._request("POST", "/kiosk/enroll-face", json_body=payload)
        if resp.status_code in (200, 201):
            body = _parse_json_dict(resp)
            data = _unwrap_data(body, expected_keys=("userId", "biometricStatus", "enrolledAt"))
            logger.info("enroll_face thành công: session=%s", session_token[:8])
            return data

        self._raise_for_non_2xx(resp, "Đăng ký khuôn mặt thất bại")
        return {}

    def sync_batch(
        self,
        records: list[dict[str, Any]],
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        """Đồng bộ lô bản ghi ngoại tuyến theo chuẩn `KioskSyncBatchRequest` (`POST /api/v1/kiosk/sync-batch`)."""
        formatted_records: list[dict[str, Any]] = []
        default_iso_now = datetime.fromtimestamp(self._clock(), tz=UTC).isoformat()

        for r in records:
            local_rec_id = (
                r.get("local_record_id")
                or r.get("localRecordId")
                or r.get("id")
                or r.get("localQueueId")
                or r.get("localId")
            )
            uid = (
                r.get("user_id")
                if r.get("user_id") is not None
                else r.get("userId")
                if r.get("userId") is not None
                else r.get("employee_id")
                if r.get("employee_id") is not None
                else r.get("employeeId")
            )
            raw_source = str(
                r.get("capture_source")
                or r.get("captureSource")
                or r.get("verification_method")
                or r.get("verificationMethod")
                or "KIOSK_FACE"
            ).upper()
            capture_source = (
                "KIOSK_PIN"
                if raw_source in ("KIOSK_PIN", "VERIFICATION_PIN", "PIN")
                else "KIOSK_FACE"
            )
            rec_idem = r.get("idempotency_key") or r.get("idempotencyKey") or str(uuid.uuid4())
            p_ts = (
                r.get("punch_timestamp")
                or r.get("punchTimestamp")
                or r.get("punch_time")
                or default_iso_now
            )
            raw_skew = (
                r.get("clock_skew_ms")
                if r.get("clock_skew_ms") is not None
                else r.get("clockSkewMs")
            )
            if raw_skew is None:
                raw_drift = (
                    r.get("clock_drift_offset")
                    if r.get("clock_drift_offset") is not None
                    else r.get("clockDriftOffset")
                )
                skew_ms = (
                    int(round(float(raw_drift) * 1000.0))
                    if raw_drift is not None
                    else self.clock_skew_ms
                )
            else:
                skew_ms = int(raw_skew)

            offline_pin_verified = bool(
                r.get("offline_pin_verified")
                if "offline_pin_verified" in r
                else r.get("offlinePinVerified", False)
            )
            verifier_pin_updated_at = r.get("verifier_pin_updated_at") or r.get(
                "verifierPinUpdatedAt"
            )

            formatted_records.append(
                {
                    "localRecordId": str(local_rec_id if local_rec_id is not None else ""),
                    "idempotencyKey": str(rec_idem),
                    "userId": int(uid) if uid is not None else 0,
                    "punchTimestamp": str(p_ts),
                    "captureSource": capture_source,
                    "siteTimezone": str(
                        r.get("site_timezone") or r.get("siteTimezone") or "Asia/Ho_Chi_Minh"
                    ),
                    "offlinePinVerified": offline_pin_verified,
                    "verifierPinUpdatedAt": verifier_pin_updated_at,
                    "clockSkewMs": skew_ms,
                }
            )

        if idempotency_key:
            batch_idem_key = idempotency_key
        elif len(formatted_records) == 1:
            batch_idem_key = formatted_records[0]["idempotencyKey"]
        elif formatted_records:
            joined = ",".join(item["idempotencyKey"] for item in formatted_records)
            batch_idem_key = str(uuid.uuid5(uuid.NAMESPACE_OID, joined))
        else:
            batch_idem_key = str(uuid.uuid4())

        resp = self._request(
            "POST",
            "/kiosk/sync-batch",
            json_body={"records": formatted_records},
            idempotency_key=batch_idem_key,
            timeout=10.0,
        )
        if resp.status_code == 200:
            raw_body = _parse_json_dict(resp)
            parsed = parse_sync_batch_response(raw_body)
            logger.info("sync_batch thành công: gửi %d bản ghi", len(formatted_records))
            return parsed

        self._raise_for_non_2xx(resp, "Đồng bộ lô ngoại tuyến thất bại")
        return {}
