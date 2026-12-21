// Implements: FR-01..FR-07, FR-13, FR-19, FR-20, UI-19..UI-23
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Window
import QtQuick.Layouts
import "theme"
import "components"
import "dialogs" as Dialogs

Window {
    id: window

    readonly property bool prodLockdown: (typeof isProdMode !== "undefined" && isProdMode)

    width: Theme.outerWidth   // 1080
    height: Theme.outerHeight // 1920
    minimumWidth: prodLockdown ? 0 : 360
    minimumHeight: prodLockdown ? 0 : 640
    visible: true
    flags: prodLockdown
        ? (Qt.Window | Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint)
        : Qt.Window
    visibility: prodLockdown ? Window.FullScreen : Window.Windowed
    title: (typeof kioskViewModel !== "undefined" && kioskViewModel)
        ? (kioskViewModel.organizationName + " - " + kioskViewModel.kioskCode + " (Kiosk)")
        : "FAS - Trạm Điểm Danh Kiosk"
    color: Theme.bgOuter      // #222222

    readonly property real scaleRatio: Math.min(width / Theme.outerWidth, height / Theme.outerHeight)

    property string viewState: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.isStandby) ? "STANDBY" : "ACTIVE"
    readonly property bool isUnauthorized: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.kioskUnauthorized : false
    readonly property string revocationCode: (typeof kioskViewModel !== "undefined" && kioskViewModel && typeof kioskViewModel.kioskRevocationCode !== "undefined" && kioskViewModel.kioskRevocationCode)
        ? kioskViewModel.kioskRevocationCode
        : (window.isUnauthorized ? "KIOSK_UNAUTHORIZED" : "")
    readonly property bool isRevoked: window.isUnauthorized || window.revocationCode !== ""
    readonly property bool isCacheExpired: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.offlineCacheExpired : false

    Item {
        id: canvasWrapper
        anchors.centerIn: parent
        width: Theme.outerWidth * window.scaleRatio
        height: Theme.outerHeight * window.scaleRatio

        Rectangle {
            id: outerBezel
            width: Theme.outerWidth
            height: Theme.outerHeight
            scale: window.scaleRatio
            transformOrigin: Item.TopLeft
            color: Theme.bgOuter

            Rectangle {
                id: luminousCanvas
                x: Theme.outerPadding
                y: Theme.outerPadding
                width: Theme.canvasWidth
                height: Theme.canvasHeight
                radius: Theme.radiusXl
                color: Theme.bgCanvas
                clip: true

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: Theme.canvasPadding
                    spacing: Theme.canvasSpacing

                    // ================= 1. STATION HEADER (968 x 120) =================
                    PortraitHeaderBar {
                        id: headerBar
                        objectName: "portraitHeaderBar"
                        Layout.fillWidth: true
                        Layout.preferredHeight: Theme.headerHeight

                        onMaintenanceExitRequested: {
                            maintenanceExitDialog.open()
                        }
                    }

                    // ================= 1a. BANNER KIOSK_UNAUTHORIZED / DEACTIVATED / SECRET_ROTATED (UI-19..UI-22) =================
                    Rectangle {
                        id: kioskUnauthorizedBanner
                        objectName: "kioskUnauthorizedBanner"
                        visible: window.isRevoked
                        Layout.fillWidth: true
                        Layout.preferredHeight: Math.max(76, unauthRow.implicitHeight + 24)
                        radius: Theme.radiusMd
                        color: Theme.statusErrorBg
                        border.color: Theme.statusError
                        border.width: 2

                        RowLayout {
                            id: unauthRow
                            anchors.fill: parent
                            anchors.leftMargin: 20
                            anchors.rightMargin: 20
                            spacing: 14

                            Text {
                                text: window.revocationCode === "KIOSK_SECRET_ROTATED" ? "🔑" : "⛔"
                                font.pixelSize: 26
                                color: Theme.statusError
                            }

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2

                                Text {
                                    objectName: "kioskRevocationTitle"
                                    text: {
                                        switch (window.revocationCode) {
                                            case "KIOSK_DEACTIVATED":
                                                return "KIOSK_DEACTIVATED — Trạm Kiosk đã bị vô hiệu hóa"
                                            case "KIOSK_SECRET_ROTATED":
                                                return "KIOSK_SECRET_ROTATED — Khóa xác thực Kiosk đã được xoay"
                                            default:
                                                return "KIOSK_UNAUTHORIZED — Trạm Kiosk chưa được cấp phép hoặc đã bị thu hồi"
                                        }
                                    }
                                    font.family: Theme.fontFamily
                                    font.pixelSize: 16
                                    font.bold: true
                                    color: Theme.statusError
                                    wrapMode: Text.WordWrap
                                    Layout.fillWidth: true
                                }

                                Text {
                                    objectName: "kioskRevocationSubtitle"
                                    text: {
                                        if (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.kioskUnauthorizedMessage) {
                                            return kioskViewModel.kioskUnauthorizedMessage
                                        }
                                        switch (window.revocationCode) {
                                            case "KIOSK_DEACTIVATED":
                                                return "Thiết bị này đã ngừng hoạt động bởi Quản trị viên. Vui lòng liên hệ IT/HR."
                                            case "KIOSK_SECRET_ROTATED":
                                                return "Khóa X-Kiosk-Secret đã thay đổi. Vui lòng cập nhật cấu hình bảo mật mới trên trạm."
                                            default:
                                                return "Vui lòng liên hệ Quản trị viên kiểm tra X-Kiosk-Id / X-Kiosk-Secret."
                                        }
                                    }
                                    font.family: Theme.fontFamily
                                    font.pixelSize: 14
                                    color: "#7F1D1D"
                                    wrapMode: Text.WordWrap
                                    Layout.fillWidth: true
                                }
                            }
                        }
                    }

                    // ================= 1b. BANNER OFFLINE_CACHE_EXPIRED / CLOCK_ROLLBACK (UI-19..UI-21) =================
                    Rectangle {
                        id: offlineCacheExpiredBanner
                        objectName: "offlineCacheExpiredBanner"
                        visible: window.isCacheExpired && !window.isRevoked
                        Layout.fillWidth: true
                        Layout.preferredHeight: Math.max(76, ttlRow.implicitHeight + 24)
                        radius: Theme.radiusMd
                        color: Theme.statusWarningBg
                        border.color: Theme.statusWarning
                        border.width: 2

                        RowLayout {
                            id: ttlRow
                            anchors.fill: parent
                            anchors.leftMargin: 20
                            anchors.rightMargin: 20
                            spacing: 14

                            Text {
                                text: "⚠"
                                font.pixelSize: 26
                                color: Theme.statusWarning
                            }

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2

                                Text {
                                    text: {
                                        const reason = (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.offlineCacheExpiredReason)
                                            ? kioskViewModel.offlineCacheExpiredReason
                                            : "OFFLINE_CACHE_EXPIRED"
                                        return reason + " — Đã tạm khóa điểm danh & PIN ngoại tuyến"
                                    }
                                    font.family: Theme.fontFamily
                                    font.pixelSize: 16
                                    font.bold: true
                                    color: "#B45309"
                                    wrapMode: Text.WordWrap
                                    Layout.fillWidth: true
                                }

                                Text {
                                    text: "Bộ đệm ngoại tuyến đã quá hạn TTL hoặc đồng hồ hệ thống bị thay đổi. Vui lòng kết nối lại máy chủ."
                                    font.family: Theme.fontFamily
                                    font.pixelSize: 14
                                    color: "#78350F"
                                    wrapMode: Text.WordWrap
                                    Layout.fillWidth: true
                                }
                            }
                        }
                    }

                    // ================= 2. MAIN VIEWPORT =================
                    Item {
                        id: mainViewport
                        Layout.fillWidth: true
                        Layout.fillHeight: true

                        WelcomeCanvas {
                            id: welcomeCanvas
                            objectName: "welcomeCanvas"
                            anchors.fill: parent
                            visible: opacity > 0
                            opacity: window.viewState === "STANDBY" ? 1.0 : 0.0

                            Behavior on opacity {
                                NumberAnimation { duration: 300; easing.type: Easing.InOutQuad }
                            }
                        }

                        PortraitCameraPanel {
                            id: cameraPanel
                            objectName: "cameraPanel"
                            anchors.fill: parent
                            visible: opacity > 0
                            opacity: window.viewState === "ACTIVE" ? 1.0 : 0.0

                            Behavior on opacity {
                                NumberAnimation { duration: 300; easing.type: Easing.InOutQuad }
                            }
                        }
                    }

                    // ================= 3. ACTION DOCK (968 x 144) =================
                    PortraitActionDock {
                        id: actionDock
                        Layout.fillWidth: true
                        Layout.preferredHeight: Theme.actionDockHeight

                        onPinClicked: {
                            pinDialog.open()
                        }

                        onRegisterClicked: {
                            enrollmentDialog.open()
                        }

                        onHelpClicked: {
                            helpDialog.open()
                        }
                    }
                }
            }

            // ================= MODAL DIALOGS OVERLAYS =================
            Dialogs.PinDialog {
                id: pinDialog
                objectName: "pinDialog"
            }

            Dialogs.EnrollmentDialog {
                id: enrollmentDialog
                objectName: "enrollmentDialog"
            }

            Dialogs.HelpDialog {
                id: helpDialog
                objectName: "helpDialog"
            }

            Dialogs.MaintenanceExitDialog {
                id: maintenanceExitDialog
                objectName: "maintenanceExitDialog"
            }
        }
    }

    Connections {
        target: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel : null

        function onIsStandbyChanged(standby) {
            if (standby) {
                var isEnrollActive = (typeof enrollmentDialog !== "undefined" && enrollmentDialog && enrollmentDialog.isOpen) ||
                                     (typeof enrollmentController !== "undefined" && enrollmentController && (enrollmentController.isEnrolling || enrollmentController.currentStep > 1));
                var isPinActive = (typeof pinDialog !== "undefined" && pinDialog && pinDialog.isOpen);
                var isHelpActive = (typeof helpDialog !== "undefined" && helpDialog && helpDialog.isOpen);
                var isMaintenanceActive = (typeof maintenanceExitDialog !== "undefined" && maintenanceExitDialog && maintenanceExitDialog.isOpen);

                if (isEnrollActive || isPinActive || isHelpActive || isMaintenanceActive) {
                    if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                        kioskViewModel.setStandby(false)
                    }
                    return;
                }
            }
            window.viewState = standby ? "STANDBY" : "ACTIVE"
        }

        function onOvalStateChanged(state) {
            if (window.viewState === "STANDBY" && state !== "IDLE") {
                if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                    kioskViewModel.setStandby(false)
                }
                window.viewState = "ACTIVE"
            }
        }

        function onOpenPinDialogRequested() {
            if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                kioskViewModel.setStandby(false)
            }
            window.viewState = "ACTIVE"
            pinDialog.open()
        }

        function onOpenEnrollmentDialogRequested() {
            if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                kioskViewModel.setStandby(false)
            }
            window.viewState = "ACTIVE"
            enrollmentDialog.open()
        }
    }

    Connections {
        target: (typeof maintenanceController !== "undefined" && maintenanceController) ? maintenanceController : null

        function onDialogOpenRequested() {
            maintenanceExitDialog.open()
        }
    }

    Item {
        id: shortcutHandler
        focus: true
        Component.onCompleted: forceActiveFocus()

        Keys.onPressed: function(event) {
            const ctrlHeld = (event.modifiers & Qt.ControlModifier) !== 0;
            const shiftHeld = (event.modifiers & Qt.ShiftModifier) !== 0;
            const altHeld = (event.modifiers & Qt.AltModifier) !== 0;
            if (ctrlHeld && shiftHeld && altHeld && event.key === Qt.Key_X) {
                maintenanceExitDialog.open()
                event.accepted = true
                return
            }

            if (window.prodLockdown) {
                const metaHeld = (event.modifiers & Qt.MetaModifier) !== 0;
                if (metaHeld || (altHeld && (event.key === Qt.Key_F4 || event.key === Qt.Key_Tab || event.key === Qt.Key_Escape))) {
                    event.accepted = true;
                    return;
                }
            }

            var isDialogOpen = (typeof enrollmentDialog !== "undefined" && enrollmentDialog && enrollmentDialog.isOpen) ||
                               (typeof pinDialog !== "undefined" && pinDialog && pinDialog.isOpen) ||
                               (typeof helpDialog !== "undefined" && helpDialog && helpDialog.isOpen) ||
                               (typeof maintenanceExitDialog !== "undefined" && maintenanceExitDialog && maintenanceExitDialog.isOpen);
            if (isDialogOpen) {
                if (event.key === Qt.Key_Escape) {
                    if (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.isEnrolling) {
                        enrollmentController.reset()
                    }
                    if (pinDialog) pinDialog.close()
                    if (enrollmentDialog) enrollmentDialog.close()
                    if (helpDialog) helpDialog.close()
                    if (maintenanceExitDialog) maintenanceExitDialog.close()
                    event.accepted = true
                }
                return;
            }

            const isDev = (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.isDevMode)

            if (event.key === Qt.Key_Space) {
                if (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.isEnrolling) {
                    if (isDev) {
                        enrollmentController.completeCaptureStep()
                        event.accepted = true
                    }
                    return
                }
                if (isDev) {
                    if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                        kioskViewModel.setStandby(false)
                        kioskViewModel.simulateSuccess()
                    }
                    window.viewState = "ACTIVE"
                    event.accepted = true
                }
            } else if (event.key === Qt.Key_0) {
                if (isDev) {
                    if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                        kioskViewModel.setStandby(true)
                    }
                    window.viewState = "STANDBY"
                    event.accepted = true
                }
            } else if (event.key === Qt.Key_1) {
                if (isDev) {
                    if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                        kioskViewModel.setStandby(false)
                    }
                    window.viewState = "ACTIVE"
                    event.accepted = true
                }
            } else if (event.key === Qt.Key_F1) {
                helpDialog.open()
                event.accepted = true
            } else if (event.key === Qt.Key_F2) {
                pinDialog.open()
                event.accepted = true
            } else if (event.key === Qt.Key_F3) {
                enrollmentDialog.open()
                event.accepted = true
            } else if (event.key === Qt.Key_Escape) {
                if (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.isEnrolling) {
                    enrollmentController.reset()
                }
                pinDialog.close()
                enrollmentDialog.close()
                helpDialog.close()
                event.accepted = true
            }
        }
    }
}
