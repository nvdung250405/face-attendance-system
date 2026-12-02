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

    // =========================================================================
    // 1. KÍCH THƯỚC CHUẨN DỌC FIGMA (PORTRAIT 9:16 CHO DEV) / FULLSCREEN LOCKDOWN (--prod)
    // =========================================================================
    width: Theme.outerWidth   // 1080
    height: Theme.outerHeight // 1920
    minimumWidth: prodLockdown ? 0 : 360
    minimumHeight: prodLockdown ? 0 : 640
    visible: true
    flags: prodLockdown
        ? (Qt.Window | Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint)
        : Qt.Window
    visibility: prodLockdown ? Window.FullScreen : Window.Windowed
    title: "NVD - Trạm Điểm Danh Kiosk"
    color: Theme.bgOuter      // #222222

    // Tỷ lệ co giãn tự động Proportional Scale Ratio (giữ trọn vẹn bố cục 1080x1920)
    readonly property real scaleRatio: Math.min(width / Theme.outerWidth, height / Theme.outerHeight)

    // Máy trạng thái hiển thị trung tâm: "STANDBY" (Chờ chào mừng) hoặc "ACTIVE" (Quét camera)
    property string viewState: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.isStandby) ? "STANDBY" : "ACTIVE"

    // Khung Canvas chính căn giữa màn hình
    Item {
        id: canvasWrapper
        anchors.centerIn: parent
        width: Theme.outerWidth * window.scaleRatio
        height: Theme.outerHeight * window.scaleRatio

        // Viền đệm 32px ngoài khung bezel Kiosk theo chuẩn Figma
        Rectangle {
            id: outerBezel
            width: Theme.outerWidth
            height: Theme.outerHeight
            scale: window.scaleRatio
            transformOrigin: Item.TopLeft
            color: Theme.bgOuter

            // Luminous Kiosk Canvas (1016 x 1856 px, Radius 20px, Fill #F5F6F8)
            Rectangle {
                id: luminousCanvas
                x: Theme.outerPadding  // 32px
                y: Theme.outerPadding  // 32px
                width: Theme.canvasWidth   // 1016px
                height: Theme.canvasHeight // 1856px
                radius: Theme.radiusXl     // 20px
                color: Theme.bgCanvas      // #F5F6F8
                clip: true

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: Theme.canvasPadding // 24px
                    spacing: Theme.canvasSpacing         // 24px

                    // ================= 1. STATION HEADER (968 x 120) =================
                    PortraitHeaderBar {
                        id: headerBar
                        Layout.fillWidth: true
                        Layout.preferredHeight: Theme.headerHeight // 120px
                    }

                    // ================= 2. MAIN VIEWPORT (968 x 1496) =================
                    Item {
                        id: mainViewport
                        Layout.fillWidth: true
                        Layout.fillHeight: true

                        // Chế độ A: Màn hình Chờ Chào mừng (WelcomeCanvas)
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

                        // Chế độ B: Màn hình Quét Camera Trực tiếp (PortraitCameraPanel)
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
                        Layout.preferredHeight: Theme.actionDockHeight // 144px

                        onPinClicked: {
                            console.log("[ACTION] Mở bàn phím số PIN dự phòng")
                            pinDialog.open()
                        }

                        onRegisterClicked: {
                            console.log("[ACTION] Mở quy trình đăng ký khuôn mặt mới")
                            enrollmentDialog.open()
                        }

                        onHelpClicked: {
                            console.log("[ACTION] Mở hướng dẫn sử dụng trạm")
                            helpDialog.open()
                        }
                    }
                }
            }

            // ================= MODAL DIALOGS OVERLAYS (NẰM TRONG HỆ TỌA ĐỘ 1080x1920) =================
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
        }
    }

    // ================= KẾT NỐI SỰ KIỆN TỪ BACKEND VIEWMODEL =================
    Connections {
        target: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel : null

        function onIsStandbyChanged(standby) {
            if (standby) {
                var isEnrollActive = (typeof enrollmentDialog !== "undefined" && enrollmentDialog && enrollmentDialog.isOpen) ||
                                     (typeof enrollmentController !== "undefined" && enrollmentController && (enrollmentController.isEnrolling || enrollmentController.currentStep > 0));
                var isPinActive = (typeof pinDialog !== "undefined" && pinDialog && pinDialog.isOpen);
                var isHelpActive = (typeof helpDialog !== "undefined" && helpDialog && helpDialog.isOpen);

                if (isEnrollActive || isPinActive || isHelpActive) {
                    if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                        kioskViewModel.setStandby(false)
                    }
                    return;
                }
            }
            window.viewState = standby ? "STANDBY" : "ACTIVE"
        }

        function onOvalStateChanged(state) {
            // Khi có sự kiện nhận diện, tự động đánh thức về ACTIVE nếu đang ở STANDBY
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

    // ================= BỘ PHÍM TẮT DEV TESTING & VẬN HÀNH =================
    Item {
        id: shortcutHandler
        focus: true
        Component.onCompleted: forceActiveFocus()

        Keys.onPressed: function(event) {
            // Chế độ --prod: khóa phím tắt thoát/chuyển cửa sổ hệ điều hành (Alt+F4, Alt+Tab, Meta)
            if (window.prodLockdown) {
                const altHeld = (event.modifiers & Qt.AltModifier) !== 0;
                const metaHeld = (event.modifiers & Qt.MetaModifier) !== 0;
                if (metaHeld || (altHeld && (event.key === Qt.Key_F4 || event.key === Qt.Key_Tab || event.key === Qt.Key_Escape))) {
                    event.accepted = true;
                    return;
                }
            }

            // Khi có bất kỳ modal dialog nào đang mở, không xử lý phím tắt ở root
            var isDialogOpen = (typeof enrollmentDialog !== "undefined" && enrollmentDialog && enrollmentDialog.isOpen) ||
                               (typeof pinDialog !== "undefined" && pinDialog && pinDialog.isOpen) ||
                               (typeof helpDialog !== "undefined" && helpDialog && helpDialog.isOpen);
            if (isDialogOpen) {
                if (event.key === Qt.Key_Escape) {
                    if (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.isEnrolling) {
                        enrollmentController.reset()
                    }
                    if (pinDialog) pinDialog.close()
                    if (enrollmentDialog) enrollmentDialog.close()
                    if (helpDialog) helpDialog.close()
                    event.accepted = true
                }
                return;
            }

            const isDev = (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.isDevMode)

            if (event.key === Qt.Key_Space) {
                if (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.isEnrolling) {
                    if (isDev) {
                        console.log("[ENROLL] Phím Space: Chụp nhanh / hoàn tất lấy mẫu đăng ký (Dev mode)")
                        enrollmentController.completeCaptureStep()
                        event.accepted = true
                    }
                    return
                }
                if (isDev) {
                    console.log("[TEST] Giả lập nhận diện thành công (Dev mode)")
                    if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                        kioskViewModel.setStandby(false)
                        kioskViewModel.simulateSuccess()
                    }
                    window.viewState = "ACTIVE"
                    event.accepted = true
                }
            } else if (event.key === Qt.Key_0) {
                if (isDev) {
                    console.log("[TEST] Chuyển viewState -> STANDBY (Dev mode)")
                    if (typeof kioskViewModel !== "undefined" && kioskViewModel) {
                        kioskViewModel.setStandby(true)
                    }
                    window.viewState = "STANDBY"
                    event.accepted = true
                }
            } else if (event.key === Qt.Key_1) {
                if (isDev) {
                    console.log("[TEST] Chuyển viewState -> ACTIVE (Dev mode)")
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


