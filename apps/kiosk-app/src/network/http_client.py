"""Module máy khách HTTP REST (KioskHttpClient) cho phân hệ Kiosk Desktop.

Tài liệu tham chiếu:
- API SPECS: API-KSK-001 đến API-KSK-005 (docs/service-docs/kiosk-app/api/api-specs.md)
- API DESIGN: APD-KSK-001 - KioskHttpClient (docs/service-docs/kiosk-app/api/api-design.md)
- API BUILD PLAN: ABL-KSK-001 (docs/service-docs/kiosk-app/api/api-build-plan.md)
"""

import email.utils
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import numpy as np

from config.logger import get_logger
from config.settings import settings

logger = get_logger("http_client")


class KioskNetworkError(Exception):
    """Lỗi mạng (timeout, mất kết nối, lỗi máy chủ 5xx)."""

    pass


class KioskOtpError(Exception):
    """Lỗi xác thực mã OTP kích hoạt (không hợp lệ, đã hết hạn, đã dùng)."""

    def __init__(self, message: str, code: str = "OTP_INVALID") -> None:
        super().__init__(message)
        self.code = code


class KioskPinError(Exception):
    """Lỗi xác thực mã PIN dự phòng (sai mã PIN, mã PIN bị khóa)."""

    def __init__(
        self, message: str, code: str = "PIN_INVALID", locked_until: str | None = None
    ) -> None:
        super().__init__(message)
        self.code = code
        self.locked_until = locked_until


class KioskCooldownConflict(Exception):
    """Lỗi trùng lặp quẹt thẻ trong khoảng Cooldown (409 Conflict)."""

    pass


class KioskUnauthorizedError(Exception):
    """Lỗi xác thực trạm Kiosk (401 Unauthorized - sai kiosk_id hoặc secret_token)."""

    pass


class KioskHttpClient:
    """Đóng gói httpx.Client thực hiện gọi REST API với tự động tiêm Header và xử lý lỗi chuẩn."""

    def __init__(
        self,
        base_url: str | None = None,
        kiosk_id: str | None = None,
        secret_token: str | None = None,
        timeout: float = 3.0,
        client: httpx.Client | None = None,
    ) -> None:
        """Khởi tạo KioskHttpClient.

        Args:
            base_url: URL gốc của REST API (mặc định lấy từ settings: http://localhost:8080/api/v1).
            kiosk_id: Mã định danh trạm Kiosk (mặc định từ settings).
            secret_token: Khóa bảo mật Bearer token của Kiosk.
            timeout: Thời gian chờ tối đa cho mỗi request (mặc định 3.0s theo API Specs).
            client: Tuỳ chọn nạp client bên ngoài (hữu ích cho mock testing).
        """
        self.base_url: str = (base_url or settings.backend_url).rstrip("/")
        self.kiosk_id: str = kiosk_id or settings.kiosk_id
        self.secret_token: str = secret_token or settings.kiosk_secret_token
        self.timeout: float = timeout
        self.clock_drift_offset: float = 0.0

        self._custom_client = client
        self._internal_client: httpx.Client | None = None

    def _get_headers(self) -> dict[str, str]:
        """Tạo các header bắt buộc theo chuẩn API SPECS Mục 1."""
        return {
            "Content-Type": "application/json; charset=UTF-8",
            "X-Kiosk-Id": self.kiosk_id,
            "X-Kiosk-Secret": self.secret_token,
        }

    def _get_client(self) -> httpx.Client:
        """Lấy client hiện hành hoặc khởi tạo client mới với connection pooling."""
        if self._custom_client is not None:
            return self._custom_client
        if self._internal_client is None or self._internal_client.is_closed:
            self._internal_client = httpx.Client(
                timeout=self.timeout,
                headers=self._get_headers(),
            )
        return self._internal_client

    def _check_clock_drift(self, response: httpx.Response) -> None:
        """Phân tích HTTP Date header từ phản hồi backend và kiểm tra lệch đồng hồ."""
        date_header = response.headers.get("Date") if hasattr(response, "headers") else None
        if not date_header:
            return
        try:
            server_time = email.utils.parsedate_to_datetime(date_header)
            if server_time.tzinfo is None:
                server_time = server_time.replace(tzinfo=UTC)
            local_time = datetime.now(UTC)
            drift = (local_time - server_time).total_seconds()
            self.clock_drift_offset = drift
            if abs(drift) > 5.0:
                logger.warning(
                    "CẢNH BÁO: Lệch đồng hồ Kiosk và Server vượt ngưỡng 5.0s (độ lệch: %.2fs). Kiosk UTC: %s, Server UTC: %s",
                    drift,
                    local_time.isoformat(),
                    server_time.isoformat(),
                )
        except Exception as exc:
            logger.debug("Lỗi phân tích cú pháp HTTP Date header: %s", exc)

    def close(self) -> None:
        """Đóng kết nối client nội bộ an toàn."""
        if self._internal_client is not None and not self._internal_client.is_closed:
            try:
                self._internal_client.close()
            except Exception as exc:
                logger.debug("Lỗi khi đóng client HTTP nội bộ: %s", exc)
            self._internal_client = None

    def ping(self) -> dict[str, Any]:
        """Gửi tín hiệu nhịp tim Kiosk lên backend (POST /api/v1/kiosk/ping)."""
        client = self._get_client()
        url = f"{self.base_url}/kiosk/ping"
        try:
            resp = client.post(url, headers=self._get_headers(), timeout=self.timeout)
            self._check_clock_drift(resp)
            resp.raise_for_status()
            return resp.json()
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 401:
                raise KioskUnauthorizedError(
                    f"Trạm {self.kiosk_id} không có quyền gửi nhịp tim (sai mã bí mật)."
                ) from exc
            raise KioskNetworkError(
                f"Lỗi phản hồi khi ping: HTTP {exc.response.status_code}"
            ) from exc
        except httpx.RequestError as exc:
            raise KioskNetworkError(f"Không thể kết nối đến máy chủ khi ping: {exc}") from exc

    def check_health(self) -> bool:
        """Kiểm tra độ sẵn sàng và duy trì nhịp tim kết nối của máy chủ backend."""
        client = self._get_client()
        # Ưu tiên gửi ping kèm header định danh để cập nhật trạng thái trực tuyến
        try:
            resp = client.post(
                f"{self.base_url}/kiosk/ping",
                headers=self._get_headers(),
                timeout=self.timeout,
            )
            self._check_clock_drift(resp)
            if resp.status_code in (200, 204):
                return True
        except (httpx.RequestError, httpx.HTTPStatusError) as exc:
            logger.debug("Kiểm tra ping check_health không thành công: %s", exc)

        candidates = [
            f"{self.base_url}/kiosk/health",
            f"{self.base_url}",
        ]
        for url in candidates:
            try:
                resp = client.get(url, timeout=self.timeout)
                self._check_clock_drift(resp)
                if resp.status_code in (200, 204):
                    return True
            except (httpx.RequestError, httpx.HTTPStatusError) as exc:
                logger.debug("Kiểm tra candidate health không thành công (%s): %s", url, exc)
                continue
        return False

    def send_punch(
        self,
        employee_id: int,
        verification_method: str = "VERIFICATION_FACE",
        confidence_score: float | None = None,
        punch_timestamp: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        """Gửi điểm danh trực tiếp lên máy chủ trung tâm (API-KSK-001).

        Args:
            employee_id: Mã ID nhân viên khớp từ Gallery RAM.
            verification_method: 'VERIFICATION_FACE' hoặc 'VERIFICATION_PIN'.
            confidence_score: Điểm tương đồng Cosine (null nếu dùng PIN).
            punch_timestamp: Mốc thời gian ISO-8601 kèm múi giờ.

        Returns:
            dict[str, Any]: Dữ liệu phản hồi từ backend khi ghi nhận thành công.

        Raises:
            KioskCooldownConflict: Khi máy chủ trả về 409 COOLDOWN_ACTIVE.
            KioskNetworkError: Khi lỗi mạng hoặc timeout.
        """
        url = f"{self.base_url}/kiosk/punch"
        p_time = punch_timestamp or datetime.now(UTC).isoformat()
        payload = {
            "employeeId": employee_id,
            "punchTimestamp": p_time,
            "verificationMethod": verification_method,
            "confidenceScore": confidence_score,
        }

        headers = self._get_headers()
        headers["Idempotency-Key"] = idempotency_key or str(uuid.uuid4())

        client = self._get_client()
        try:
            resp = client.post(url, json=payload, headers=headers, timeout=self.timeout)
            self._check_clock_drift(resp)
            if resp.status_code == 200:
                data = resp.json()
                logger.info(
                    "send_punch thành công: emp_id=%d, score=%s", employee_id, confidence_score
                )
                return data
            elif resp.status_code == 409:
                err_data = resp.json() if resp.text else {}
                logger.warning("send_punch gặp 409 Conflict: %s", err_data)
                raise KioskCooldownConflict(
                    err_data.get("message", "Nhân viên đang trong thời gian Cooldown")
                )
            else:
                msg = f"Máy chủ trả về HTTP {resp.status_code}: {resp.text}"
                logger.warning("send_punch thất bại: %s", msg)
                raise KioskNetworkError(msg)
        except (httpx.RequestError, httpx.TimeoutException) as exc:
            logger.warning("Lỗi mạng khi gọi send_punch: %s", exc)
            raise KioskNetworkError(str(exc)) from exc

    def sync_batch(
        self,
        records: list[dict[str, Any]],
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        """Đồng bộ bù danh sách bản ghi điểm danh ngoại tuyến (API-KSK-002).

        Args:
            records: Danh sách tối đa 50 bản ghi ngoại tuyến từ SQLite.
            idempotency_key: Khóa chống trùng lặp gửi lô (tự sinh UUID nếu bỏ trống).

        Returns:
            dict[str, Any]: Dữ liệu phản hồi gồm syncedLocalIds, failedLocalIds.
        """
        url = f"{self.base_url}/kiosk/sync-batch"
        formatted_records = []
        for r in records:
            item = {
                "localQueueId": r.get("id") or r.get("localQueueId") or r.get("localId"),
                "employeeId": r.get("employee_id") or r.get("employeeId"),
                "punchTimestamp": r.get("punch_timestamp")
                or r.get("punchTimestamp")
                or r.get("punch_time"),
                "verificationMethod": r.get("verification_method")
                or r.get("verificationMethod")
                or "VERIFICATION_FACE",
                "confidenceScore": r.get("confidence_score")
                if r.get("confidence_score") is not None
                else r.get("confidenceScore"),
            }
            rec_idem = r.get("idempotency_key") or r.get("idempotencyKey")
            if rec_idem:
                item["idempotencyKey"] = str(rec_idem)
            formatted_records.append(item)

        payload = {
            "records": formatted_records,
        }

        if idempotency_key:
            batch_idem_key = idempotency_key
        elif len(records) == 1 and (
            records[0].get("idempotency_key") or records[0].get("idempotencyKey")
        ):
            batch_idem_key = str(
                records[0].get("idempotency_key") or records[0].get("idempotencyKey")
            )
        elif records and all(r.get("idempotency_key") or r.get("idempotencyKey") for r in records):
            joined = ",".join(
                str(r.get("idempotency_key") or r.get("idempotencyKey")) for r in records
            )
            batch_idem_key = str(uuid.uuid5(uuid.NAMESPACE_OID, joined))
        else:
            batch_idem_key = str(uuid.uuid4())

        headers = self._get_headers()
        headers["Idempotency-Key"] = batch_idem_key

        client = self._get_client()
        try:
            resp = client.post(url, json=payload, headers=headers, timeout=10.0)
            self._check_clock_drift(resp)
            if resp.status_code == 200:
                data = resp.json()
                logger.info("sync_batch thành công: gửi %d bản ghi", len(formatted_records))
                return data
            else:
                raise KioskNetworkError(f"HTTP {resp.status_code}: {resp.text}")
        except (httpx.RequestError, httpx.TimeoutException) as exc:
            raise KioskNetworkError(str(exc)) from exc

    def fetch_gallery(self) -> dict[str, Any]:
        """Tải toàn bộ danh mục vector 512D của nhân viên ACTIVE khi khởi động (API-KSK-003).

        Returns:
            dict[str, Any]: Dữ liệu gồm galleryVersion, totalCount, items.
        """
        url = f"{self.base_url}/kiosk/gallery"
        client = self._get_client()
        try:
            resp = client.get(url, headers=self._get_headers(), timeout=self.timeout)
            self._check_clock_drift(resp)
            if resp.status_code == 200:
                data = resp.json()
                logger.info("fetch_gallery thành công: %s", data.get("code", "GALLERY_FETCHED"))
                return data
            else:
                raise KioskNetworkError(f"HTTP {resp.status_code}: {resp.text}")
        except (httpx.RequestError, httpx.TimeoutException) as exc:
            raise KioskNetworkError(str(exc)) from exc

    def verify_otp(self, otp: str) -> dict[str, Any]:
        """Xác minh mã OTP 6 số để kích hoạt phiên đăng ký khuôn mặt (API-KSK-004).

        Args:
            otp: Chuỗi 6 chữ số.

        Returns:
            dict[str, Any]: Dữ liệu phiên đăng ký (sessionToken, employeeId, fullName, dept).

        Raises:
            KioskOtpError: Khi mã OTP sai hoặc hết hạn.
            KioskNetworkError: Khi lỗi mạng.
        """
        url = f"{self.base_url}/kiosk/verify-otp"
        payload = {
            "otp": otp,
        }
        client = self._get_client()
        try:
            resp = client.post(url, json=payload, headers=self._get_headers(), timeout=self.timeout)
            self._check_clock_drift(resp)
            if resp.status_code == 200:
                data = resp.json()
                logger.info("verify_otp thành công: otp=%s", otp)
                return data
            elif resp.status_code in (400, 404):
                err = resp.json() if resp.text else {}
                msg = err.get("message", "Mã OTP không chính xác hoặc đã hết hạn")
                raise KioskOtpError(msg, code=err.get("code", "OTP_INVALID"))
            elif resp.status_code == 409:
                err = resp.json() if resp.text else {}
                msg = err.get("message", "Mã OTP này đã được sử dụng")
                raise KioskOtpError(msg, code="OTP_ALREADY_USED")
            else:
                raise KioskNetworkError(f"HTTP {resp.status_code}: {resp.text}")
        except (httpx.RequestError, httpx.TimeoutException) as exc:
            raise KioskNetworkError(str(exc)) from exc

    def enroll_face(
        self,
        otp: str,
        session_token: str,
        vector512: list[float] | np.ndarray | None = None,
        templates: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Nạp bộ vector đặc trưng đa tư thế lên máy chủ trung tâm (API-KSK-005, FEAT-ENROLL-001).

        Args:
            otp: Mã OTP đã xác minh.
            session_token: Token phiên nhận được từ verify_otp.
            vector512: Vector 512D chuẩn hóa L2 = 1.0 (fallback tương thích ngược).
            templates: Danh sách 3 mẫu đa tư thế [{"poseType": "...", "vector512": [...]}, ...].

        Returns:
            dict[str, Any]: Dữ liệu hoàn tất đăng ký (employeeId, templateCount, status).
        """
        url = f"{self.base_url}/kiosk/enroll-face"
        payload: dict[str, Any] = {
            "otp": otp,
            "sessionToken": session_token,
        }

        if templates is not None:
            if len(templates) != 3:
                raise ValueError(
                    "templates bắt buộc phải có đúng 3 phần tử (FRONTAL, LEFT_TILT, RIGHT_TILT)"
                )
            payload["templates"] = templates

        if vector512 is not None:
            flat_vec = np.asarray(vector512, dtype=np.float32).flatten()
            if flat_vec.shape[0] != 512:
                raise ValueError(f"Vector phải có đúng 512 chiều, hiện tại: {flat_vec.shape[0]}D")
            norm = float(np.linalg.norm(flat_vec))
            if norm > 1e-6:
                flat_vec = flat_vec / norm
            payload["vector512"] = flat_vec.tolist()

        if templates is None and vector512 is None:
            raise ValueError("Cần cung cấp ít nhất templates hoặc vector512")

        client = self._get_client()
        try:
            resp = client.post(url, json=payload, headers=self._get_headers(), timeout=self.timeout)
            self._check_clock_drift(resp)
            if resp.status_code in (200, 201):
                data = resp.json()
                logger.info("enroll_face thành công: session=%s", session_token[:8])
                return data
            else:
                raise KioskNetworkError(f"HTTP {resp.status_code}: {resp.text}")
        except (httpx.RequestError, httpx.TimeoutException) as exc:
            raise KioskNetworkError(str(exc)) from exc

    def verify_pin(self, employee_code: str, pin: str) -> dict[str, Any]:
        """Xác thực mã PIN 6 số qua Backend trước khi ghi nhận điểm danh (API-KSK-007).

        Args:
            employee_code: Mã nhân viên (ví dụ: 'NV-1042').
            pin: Chuỗi mã PIN 6 số.

        Returns:
            dict[str, Any]: Dữ liệu thẩm định (employeeId, employeeCode, fullName, department).

        Raises:
            KioskPinError: Khi mã PIN sai (401) hoặc đang bị khóa (423).
            KioskNetworkError: Khi gặp sự cố mạng hoặc timeout.
        """
        url = f"{self.base_url}/kiosk/verify-pin"
        payload = {
            "employeeCode": employee_code,
            "pin": pin,
        }
        client = self._get_client()
        try:
            resp = client.post(url, json=payload, headers=self._get_headers(), timeout=self.timeout)
            self._check_clock_drift(resp)
            if resp.status_code == 200:
                data = resp.json()
                logger.info("verify_pin thành công cho mã NV: %s", employee_code)
                return data
            elif resp.status_code == 401:
                err = resp.json() if resp.text else {}
                msg = err.get("message", "Mã PIN không chính xác")
                raise KioskPinError(msg, code=err.get("code", "PIN_INVALID"))
            elif resp.status_code == 423:
                err = resp.json() if resp.text else {}
                msg = err.get("message", "Mã PIN đang bị khóa do nhập sai nhiều lần")
                locked_until = (
                    err.get("data", {}).get("lockedUntil")
                    if isinstance(err.get("data"), dict)
                    else None
                )
                raise KioskPinError(
                    msg, code=err.get("code", "PIN_LOCKED"), locked_until=locked_until
                )
            else:
                raise KioskNetworkError(f"HTTP {resp.status_code}: {resp.text}")
        except (httpx.RequestError, httpx.TimeoutException) as exc:
            raise KioskNetworkError(str(exc)) from exc
