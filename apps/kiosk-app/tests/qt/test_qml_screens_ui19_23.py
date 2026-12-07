"""Kiểm thử QML UI-19..UI-23 qua QQmlComponent (QT_QPA_PLATFORM=offscreen) và luồng main.py.

# Implements: FR-01..FR-07, FR-13, FR-19, FR-20 | Ref: UI-19..UI-23, ADR-0001, ADR-0002, ADR-0004, ADR-0005
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import sys
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import numpy as np
from PySide6.QtCore import QEvent, QMetaObject, QObject, Qt, QUrl
from PySide6.QtGui import QGuiApplication, QKeyEvent
from PySide6.QtQml import QQmlComponent, QQmlEngine
from PySide6.QtQuick import QQuickItem, QQuickWindow

KIOSK_ROOT = Path(__file__).resolve().parents[2]
if str(KIOSK_ROOT) not in sys.path:
    sys.path.insert(0, str(KIOSK_ROOT))

import main as kiosk_main  # noqa: E402
from config.settings import KioskConfig  # noqa: E402
from core.cooldown.cooldown_tracker import CooldownTracker  # noqa: E402
from core.offline.sqlite_manager import SQLiteQueueManager  # noqa: E402
from core.security.pin_security import (  # noqa: E402
    PinSecurityManager,
    derive_offline_pin_device_key,
    derive_pin_base_kdf,
)
from core.vision.gallery_matcher import GalleryCacheManager  # noqa: E402
from network.http_client import KioskHttpClient  # noqa: E402
from presentation.controllers.enrollment_controller import EnrollmentController  # noqa: E402
from presentation.controllers.pin_controller import PinController  # noqa: E402
from presentation.providers.video_image_provider import VideoImageProvider  # noqa: E402
from presentation.viewmodels.kiosk_view_model import KioskViewModel, OvalState  # noqa: E402

QML_DIR = KIOSK_ROOT / "resources" / "qml"


def _load_qml_component(
    rel_path: str,
    *,
    view_model: KioskViewModel | None = None,
    pin_controller: PinController | None = None,
    enrollment_controller: EnrollmentController | None = None,
    is_prod_mode: bool = False,
) -> tuple[QQmlEngine, QObject]:
    """Tải trực tiếp một tệp QML bằng QQmlComponent và gắn context properties."""
    engine = QQmlEngine()
    engine.addImportPath(str(QML_DIR))
    provider = VideoImageProvider()
    engine.addImageProvider("camera", provider)
    ctx = engine.rootContext()
    ctx.setContextProperty("isProdMode", is_prod_mode)
    if view_model is not None:
        ctx.setContextProperty("kioskViewModel", view_model)
    if pin_controller is not None:
        ctx.setContextProperty("pinController", pin_controller)
    if enrollment_controller is not None:
        ctx.setContextProperty("enrollmentController", enrollment_controller)

    comp = QQmlComponent(engine, QUrl.fromLocalFile(str(QML_DIR / rel_path)))
    assert comp.isReady(), f"QML load error for {rel_path}: {comp.errorString()}"
    obj = comp.create()
    assert obj is not None, f"Failed to instantiate {rel_path}: {comp.errorString()}"
    QQmlEngine.setObjectOwnership(obj, QQmlEngine.ObjectOwnership.CppOwnership)
    keepalive: list[object] = [comp, provider]
    if isinstance(obj, QQuickItem):
        win = QQuickWindow()
        win.resize(1080, 1920)
        win.show()
        obj.setParentItem(win.contentItem())
        keepalive.append(win)
    engine._keepalive = keepalive
    return engine, obj


def _make_offline_verifier(
    *,
    user_id: int,
    employee_code: str,
    full_name: str,
    pin: str,
    kiosk_secret: str,
    kiosk_id: str,
    pin_updated_at: str = "2026-10-13T08:00:00Z",
) -> dict:
    """Tạo bản ghi verifier chuẩn HKDF-SHA256 + Argon2id khớp ADR-0005."""
    salt = b"0123456789abcdef"
    base_kdf = derive_pin_base_kdf(pin, salt)
    dev_key = derive_offline_pin_device_key(kiosk_secret, kiosk_id)
    verifier_hex = hmac.new(dev_key, base_kdf, hashlib.sha256).hexdigest()
    return {
        "userId": user_id,
        "employeeCode": employee_code,
        "fullName": full_name,
        "userPinSalt": base64.b64encode(salt).decode("ascii"),
        "kioskVerifier": verifier_hex,
        "verifierPinUpdatedAt": pin_updated_at,
        "pinLockedUntil": None,
    }


# ------------------------------------------------------------------------------
# 1. Kiểm thử tải QQmlComponent toàn bộ UI-19..UI-23
# ------------------------------------------------------------------------------


def test_qml_main_and_standby_dynamic_metadata_and_banners(qapp):
    """UI-19 & UI-20: Load main.qml, kiểm tra không hardcode NVD và hiển thị banner TTL / Unauthorized."""
    vm = KioskViewModel(
        site_id=5,
        site_name="Nhà máy Bình Dương",
        organization_name="ACME Corp",
        kiosk_code="KSK-BD-02",
        station_title="Cổng A2",
        shift_label="Ca hành chính: 08:00 - 17:00",
    )
    pin_ctrl = PinController()
    enroll_ctrl = EnrollmentController()

    engine, root = _load_qml_component(
        "main.qml",
        view_model=vm,
        pin_controller=pin_ctrl,
        enrollment_controller=enroll_ctrl,
    )
    try:
        assert "ACME Corp" in root.property("title")
        assert "KSK-BD-02" in root.property("title")
        assert "NVD" not in root.property("title")

        unauth_banner = root.findChild(QObject, "kioskUnauthorizedBanner")
        ttl_banner = root.findChild(QObject, "offlineCacheExpiredBanner")
        assert unauth_banner is not None
        assert ttl_banner is not None
        assert unauth_banner.property("visible") is False
        assert ttl_banner.property("visible") is False

        # Bật OFFLINE_CACHE_EXPIRED -> banner TTL hiện ra
        vm.set_offline_cache_expired(True, "OFFLINE_CACHE_EXPIRED")
        qapp.processEvents()
        assert ttl_banner.property("visible") is True

        # Bật KIOSK_UNAUTHORIZED -> banner unauthorized ưu tiên hiển thị
        vm.set_kiosk_unauthorized(True, "KIOSK_DEACTIVATED: Thiết bị đã bị khóa")
        qapp.processEvents()
        assert unauth_banner.property("visible") is True
        assert ttl_banner.property("visible") is False
    finally:
        root.deleteLater()
        vm.shutdown()
        pin_ctrl.shutdown()
        del engine


def test_qml_welcome_canvas_and_header_bar_online_backlog_badge(qapp):
    """UI-19: WelcomeCanvas.qml và PortraitHeaderBar.qml bind động và hiển thị backlog kể cả khi isOnline == true."""
    vm = KioskViewModel(
        site_id=2,
        site_name="Chi nhánh Hà Nội",
        organization_name="TechGroup",
        kiosk_code="KSK-HN-01",
        station_title="Sảnh tầng 2",
        shift_label="Đang trực: 08:00 - 17:30",
    )

    eng_w, welcome = _load_qml_component("components/WelcomeCanvas.qml", view_model=vm)
    eng_h, header = _load_qml_component("components/PortraitHeaderBar.qml", view_model=vm)
    try:
        org_txt = welcome.findChild(QObject, "welcomeOrgName")
        station_txt = welcome.findChild(QObject, "welcomeStationLabel")
        shift_txt = welcome.findChild(QObject, "welcomeShiftLabel")
        assert org_txt.property("text") == "TechGroup"
        assert "Chi nhánh Hà Nội" in station_txt.property("text")
        assert "KSK-HN-01" in station_txt.property("text")
        assert shift_txt.property("text") == "Đang trực: 08:00 - 17:30"
        assert "NVD" not in org_txt.property("text")
        assert "NVD" not in station_txt.property("text")

        pending_badge = header.findChild(QObject, "pendingSyncBadge")
        pending_txt = header.findChild(QObject, "pendingSyncBadgeText")
        dlq_badge = header.findChild(QObject, "dlqBadge")
        dlq_txt = header.findChild(QObject, "dlqBadgeText")
        net_txt = header.findChild(QObject, "networkBadgeText")

        assert pending_badge.property("visible") is False
        assert dlq_badge.property("visible") is False
        assert net_txt.property("text") == "Trực tuyến"

        # isOnline == True NHƯNG backlog pendingSyncCount > 0 và dlqCount > 0 -> phải hiển thị cả hai!
        vm._apply_pending_sync_count(4)
        vm._apply_dlq_count(2)
        qapp.processEvents()
        assert vm.isOnline is True
        assert pending_badge.property("visible") is True
        assert "4" in pending_txt.property("text")
        assert dlq_badge.property("visible") is True
        assert "2" in dlq_txt.property("text")
    finally:
        welcome.deleteLater()
        header.deleteLater()
        vm.shutdown()
        del eng_w, eng_h


def test_qml_camera_panel_and_result_card_offline_queued_and_errors(qapp):
    """UI-20 & UI-21: PortraitCameraPanel.qml và PortraitResultCard.qml render OFFLINE_QUEUED & các mã lỗi."""
    vm = KioskViewModel(kiosk_code="KSK-HCM-03")
    enroll_ctrl = EnrollmentController()

    eng_cam, cam = _load_qml_component(
        "components/PortraitCameraPanel.qml",
        view_model=vm,
        enrollment_controller=enroll_ctrl,
    )
    eng_card, card = _load_qml_component("components/PortraitResultCard.qml", view_model=vm)
    try:
        cam_label = cam.findChild(QObject, "cameraHeaderLabel")
        assert cam_label.property("text") == "CAMERA • KSK-HCM-03"

        # Hiển thị kết quả OFFLINE_QUEUED
        vm.displayOfflineQueuedPunchResult(
            employee_id=101,
            employee_name="Le Thi C",
            employee_code="EMP-101",
            punch_type="CHECK_IN",
            punch_time="08:05:00",
            pending_count=1,
        )
        qapp.processEvents()

        offline_badge = card.findChild(QObject, "offlineQueuedBadge")
        secondary_txt = card.findChild(QObject, "resultSecondaryText")
        assert offline_badge.property("visible") is True
        assert "OFFLINE_QUEUED" in secondary_txt.property("text")

        # Kiểm tra render các mã lỗi bắt buộc trên PortraitResultCard
        for code in (
            "COOLDOWN_ACTIVE",
            "PERIOD_LOCKED",
            "OFFLINE_CACHE_EXPIRED",
            "PIN_LOCKED",
            "PIN_NOT_CONFIGURED",
        ):
            vm._set_punch_error(code, f"Chi tiết {code}")
            qapp.processEvents()
            err_badge = card.findChild(QObject, "resultErrorBadge")
            assert err_badge.property("visible") is True
            assert card.property("errorCode") == code
    finally:
        cam.deleteLater()
        card.deleteLater()
        vm.shutdown()
        del eng_cam, eng_card


def test_qml_pin_dialog_offline_vault_and_ttl_block(qapp, tmp_path):
    """UI-21: PinDialog.qml cho phép nhập PIN khi offline + có vault, và khóa khi TTL expired / unauthorized."""
    mgr = SQLiteQueueManager(db_path=tmp_path / "pin_dlg.db")
    mgr.upsert_pin_verifiers(
        [
            _make_offline_verifier(
                user_id=77,
                employee_code="EMP-077",
                full_name="Tran C",
                pin="135790",
                kiosk_secret="sec-77",
                kiosk_id="KSK-77",
            )
        ]
    )
    vm = KioskViewModel(queue_manager=mgr)
    pin_ctrl = PinController(sqlite_manager=mgr)
    pin_ctrl.refresh_offline_vault_status(sync=True)
    vm._on_network_status_changed(False, "Mất mạng")

    engine, dlg = _load_qml_component(
        "dialogs/PinDialog.qml",
        view_model=vm,
        pin_controller=pin_ctrl,
    )
    try:
        QMetaObject.invokeMethod(dlg, "open")
        pin_ctrl.set_employee_code("EMP-077")
        for d in "135790":
            pin_ctrl.appendDigit(d)
        qapp.processEvents()

        assert dlg.property("isOffline") is True
        assert dlg.property("hasOfflinePinVault") is True
        assert dlg.property("offlinePinAllowed") is True
        assert dlg.property("pinBlocked") is False

        confirm_btn = dlg.findChild(QObject, "pinConfirmButton")
        vault_badge = dlg.findChild(QObject, "offlineVaultBadge")
        assert confirm_btn.property("isReady") is True
        assert vault_badge.property("visible") is True

        # Khi offlineCacheExpired == True -> khóa offline PIN ngay lập tức
        vm.set_offline_cache_expired(True, "OFFLINE_CACHE_EXPIRED")
        qapp.processEvents()
        assert dlg.property("pinBlocked") is True
        assert confirm_btn.property("isReady") is False
        status_txt = dlg.findChild(QObject, "pinStatusMessage")
        assert "OFFLINE_CACHE_EXPIRED" in status_txt.property("text")

        # Khi kioskUnauthorized == True -> khóa PIN
        vm.set_offline_cache_expired(False, "")
        vm.set_kiosk_unauthorized(True, "KIOSK_UNAUTHORIZED")
        qapp.processEvents()
        assert dlg.property("pinBlocked") is True
        assert "KIOSK_UNAUTHORIZED" in status_txt.property("text")
    finally:
        dlg.deleteLater()
        vm.shutdown()
        pin_ctrl.shutdown()
        del engine


def test_qml_enrollment_dialog_re_enroll_session_and_45s_key_timer_reset(qapp):
    """UI-22: EnrollmentDialog.qml hiển thị RE_ENROLL/sessionId/expiresAt và reset 45s timer trên Keys.onPressed."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "sessionToken": "sess-re-1",
                "expiresAt": "2026-10-13T09:15:00+07:00",
                "enrollmentSessionId": 8802,
                "userId": 501,
                "employeeCode": "EMP-501",
                "fullName": "Pham D",
                "sessionPurpose": "RE_ENROLL",
            },
        )

    http_client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-01",
        secret_token="sec",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    enroll_ctrl = EnrollmentController(http_client=http_client)
    vm = KioskViewModel(enrollment_controller=enroll_ctrl)

    engine, dlg = _load_qml_component(
        "dialogs/EnrollmentDialog.qml",
        view_model=vm,
        enrollment_controller=enroll_ctrl,
    )
    try:
        QMetaObject.invokeMethod(dlg, "open")
        timer = dlg.findChild(QObject, "inactivityTimer")
        card = dlg.findChild(QObject, "enrollmentCard")
        assert timer is not None
        assert timer.property("interval") == 45000
        assert timer.property("running") is True

        # Giả lập Keys.onPressed trên card -> reset 45s timer và gõ 1 phím OTP
        timer.stop()
        assert timer.property("running") is False
        key_ev = QKeyEvent(QEvent.Type.KeyPress, Qt.Key.Key_1, Qt.KeyboardModifier.NoModifier, "1")
        QGuiApplication.sendEvent(card, key_ev)
        qapp.processEvents()
        assert timer.property("running") is True
        assert enroll_ctrl.currentOtp == "1"

        # Nhập tiếp 5 chữ số để kích hoạt verify_otp -> RE_ENROLL
        for d in "23456":
            enroll_ctrl.appendOtpDigit(d)
        assert enroll_ctrl.verifyOtp() is True
        qapp.processEvents()

        title = dlg.findChild(QObject, "enrollmentModalTitle")
        badge = dlg.findChild(QObject, "sessionPurposeBadge")
        meta_banner = dlg.findChild(QObject, "sessionMetadataBanner")
        assert title.property("text") == "Đăng ký lại khuôn mặt"
        assert dlg.property("isCaptureStep") is True
        assert dlg.property("enrollmentSessionId") == 8802
        assert dlg.property("sessionPurpose") == "RE_ENROLL"
        enroll_ctrl.setCurrentStep(3)
        qapp.processEvents()
        assert badge.property("visible") is True
        assert meta_banner.property("visible") is True
    finally:
        dlg.deleteLater()
        vm.shutdown()
        del engine


def test_qml_help_dialog_documents_offline_pin_vault_and_sync_dlq(qapp):
    """UI-23: HelpDialog.qml tải sạch qua QQmlComponent và mô tả Offline PIN Vault + Sync/DLQ."""
    engine, dlg = _load_qml_component("dialogs/HelpDialog.qml")
    try:
        QMetaObject.invokeMethod(dlg, "open")
        assert dlg.property("isOpen") is True
        pin_desc = dlg.findChild(QObject, "helpOfflinePinDesc")
        sync_desc = dlg.findChild(QObject, "helpSyncDlqDesc")
        assert "Offline PIN Vault" in pin_desc.property("text")
        assert "OFFLINE_QUEUED" in pin_desc.property("text")
        assert "DLQ" in sync_desc.property("text")
        QMetaObject.invokeMethod(dlg, "close")
        assert dlg.property("isOpen") is False
    finally:
        dlg.deleteLater()
        del engine


# ------------------------------------------------------------------------------
# 2. Kiểm thử main.py online / offline PIN & Gallery/Enrollment wiring
# ------------------------------------------------------------------------------


def test_main_online_verify_pin_does_not_double_enqueue_offline_punches(qapp, tmp_path):
    """Khi online verify-pin thành công trên backend, KHÔNG được enqueue trùng vào offline_punches."""
    mgr = SQLiteQueueManager(db_path=tmp_path / "online_pin.db")
    cfg = KioskConfig(app_env="dev", kiosk_id="KSK-99", kiosk_secret_token="secret-99")

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/kiosk/verify-pin")
        assert "Idempotency-Key" in request.headers
        return httpx.Response(
            200,
            json={
                "attendanceLogId": 7001,
                "userId": 301,
                "employeeCode": "EMP-301",
                "fullName": "Nguyen Online",
                "punchType": "CHECK_IN",
                "status": "ON_TIME",
                "punchTimestamp": "2026-10-13T08:00:00+07:00",
                "workDate": "2026-10-13",
                "siteTimezone": "Asia/Ho_Chi_Minh",
            },
        )

    http_client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-99",
        secret_token="secret-99",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    pin_ctrl = PinController(sqlite_manager=mgr)
    vm = KioskViewModel(queue_manager=mgr, cooldown_tracker=CooldownTracker(60))

    kiosk_main._handle_pin_submission(
        http_client,
        pin_ctrl,
        vm,
        "EMP-301",
        "123456",
        sqlite_manager=mgr,
        config=cfg,
        run_sync=True,
    )

    assert vm.ovalState == OvalState.SUCCESS
    assert vm.lastEmployeeCode == "EMP-301"
    assert vm.lastPunchOfflineQueued is False
    assert mgr.get_unsynced_count() == 0
    vm.shutdown()
    pin_ctrl.shutdown()


def test_main_offline_pin_vault_verification_and_ttl_lock(qapp, tmp_path):
    """Offline PIN xác thực bằng HKDF+Argon2id, ghi capture_source='KIOSK_PIN' + offline_pin_verified=True; bị khóa khi TTL hết hạn."""
    mgr = SQLiteQueueManager(db_path=tmp_path / "offline_pin.db")
    cfg = KioskConfig(app_env="dev", kiosk_id="KSK-88", kiosk_secret_token="dev-secret-88")
    mgr.upsert_pin_verifiers(
        [
            _make_offline_verifier(
                user_id=401,
                employee_code="EMP-401",
                full_name="Tran Offline",
                pin="246810",
                kiosk_secret=cfg.kiosk_secret_token,
                kiosk_id=cfg.kiosk_id,
                pin_updated_at="2026-10-13T07:00:00Z",
            )
        ]
    )
    security = PinSecurityManager(sqlite_manager=mgr)
    pin_ctrl = PinController(security_manager=security, sqlite_manager=mgr)
    vm = KioskViewModel(
        queue_manager=mgr,
        cooldown_tracker=CooldownTracker(120),
        site_timezone="Asia/Ho_Chi_Minh",
    )
    vm._on_network_status_changed(False, "Offline")

    kiosk_main._handle_pin_submission(
        None,
        pin_ctrl,
        vm,
        "EMP-401",
        "246810",
        sqlite_manager=mgr,
        config=cfg,
        run_sync=True,
    )

    assert vm.ovalState == OvalState.SUCCESS
    assert vm.lastPunchOfflineQueued is True
    assert vm.lastPunchStatusCode == "OFFLINE_QUEUED"
    assert mgr.get_unsynced_count() == 1
    rows = mgr.get_unsynced_punches()
    assert rows[0]["capture_source"] == "KIOSK_PIN"
    assert rows[0]["offline_pin_verified"] is True
    assert rows[0]["verifier_pin_updated_at"] == "2026-10-13T07:00:00Z"
    assert rows[0]["local_record_id"]

    # Khi OFFLINE_CACHE_EXPIRED -> phải bị chặn
    vm.set_offline_cache_expired(True, "OFFLINE_CACHE_EXPIRED")
    kiosk_main._handle_pin_submission(
        None,
        pin_ctrl,
        vm,
        "EMP-401",
        "246810",
        sqlite_manager=mgr,
        config=cfg,
        run_sync=True,
    )
    assert pin_ctrl.errorCode == "OFFLINE_CACHE_EXPIRED"
    assert mgr.get_unsynced_count() == 1
    vm.shutdown()
    pin_ctrl.shutdown()


def test_main_load_gallery_updates_site_id_stomp_and_pin_verifiers(qapp, tmp_path):
    """_load_gallery_from_backend đồng bộ v1.0 gallery + pin-verifiers + gắn siteId cho StompWorker."""
    mgr = SQLiteQueueManager(db_path=tmp_path / "startup_load.db")
    matcher = GalleryCacheManager()
    stomp_worker = MagicMock()
    vm = KioskViewModel(queue_manager=mgr, gallery_matcher=matcher, stomp_worker=stomp_worker)

    vec = np.ones(512, dtype=np.float32)
    vec = (vec / np.linalg.norm(vec)).tolist()
    verifier = _make_offline_verifier(
        user_id=10,
        employee_code="EMP-010",
        full_name="Le Startup",
        pin="112233",
        kiosk_secret="sec",
        kiosk_id="KSK-10",
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/kiosk/gallery"):
            return httpx.Response(
                200,
                json={
                    "siteId": 7,
                    "watermark": 42,
                    "offlineCacheTtlHours": 24,
                    "templates": [
                        {
                            "userId": 10,
                            "employeeCode": "EMP-010",
                            "fullName": "Le Startup",
                            "poseType": "FRONTAL",
                            "vector": vec,
                        }
                    ],
                },
            )
        if request.url.path.endswith("/kiosk/pin-verifiers"):
            return httpx.Response(
                200,
                json={
                    "siteId": 7,
                    "watermark": 43,
                    "offlineCacheTtlHours": 24,
                    "verifiers": [verifier],
                },
            )
        return httpx.Response(404)

    http_client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-10",
        secret_token="sec",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )

    loaded = kiosk_main._load_gallery_from_backend(
        http_client,
        matcher,
        vm,
        mgr,
        stomp_worker,
        run_sync=True,
    )
    assert loaded == 1
    assert vm.siteId == 7
    assert mgr.get_site_id() == 7
    assert mgr.get_pin_verifier("EMP-010") is not None
    stomp_worker.set_site_id.assert_called_once_with(7)
    vm.shutdown()


def test_main_enrollment_completed_ignores_legacy_face_embeddings_without_templates():
    """Đã loại bỏ fallback np.mean trên faceEmbeddings: chỉ nạp khi có templates đa tư thế."""
    matcher = GalleryCacheManager()
    vec = np.ones(512, dtype=np.float32)
    vec = (vec / np.linalg.norm(vec)).tolist()

    # Không có templates -> không nạp (không tính trung bình np.mean)
    kiosk_main._apply_enrollment_completed_to_gallery(
        {"userId": 99, "faceEmbeddings": [vec, vec]},
        matcher,
    )
    assert matcher.get_count() == 0

    # Có templates 3 góc -> nạp đầy đủ
    kiosk_main._apply_enrollment_completed_to_gallery(
        {
            "userId": 99,
            "employeeCode": "EMP-099",
            "employeeName": "Multi Pose",
            "templates": [
                {"poseType": "FRONTAL", "vector": vec},
                {"poseType": "LEFT_TILT", "vector": vec},
                {"poseType": "RIGHT_TILT", "vector": vec},
            ],
        },
        matcher,
    )
    assert matcher.get_count() == 1
    assert matcher.get_template_count() == 3
