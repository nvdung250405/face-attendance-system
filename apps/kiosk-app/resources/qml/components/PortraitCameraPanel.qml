// Implements: FR-01, FR-02, FR-06, UI-20, ADR-0001
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Layouts
import "../theme"

Rectangle {
    id: root

    implicitWidth: Theme.canvasWidth - (Theme.canvasPadding * 2) // 968px
    implicitHeight: Theme.mainViewportHeight                     // 1496px
    radius: Theme.radiusXl                                       // 20px
    color: Theme.bgCamera                                        // #17191D
    clip: true

    property int frameCounter: 0
    property string kioskCode: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.kioskCode) ? kioskViewModel.kioskCode : "KIOSK"
    property string recognitionState: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.ovalState : "IDLE"
    property string cameraStatus: (typeof kioskViewModel !== "undefined" && kioskViewModel && typeof kioskViewModel.cameraStatus !== "undefined" && kioskViewModel.cameraStatus) ? kioskViewModel.cameraStatus : "ready"
    property string instructionMessage: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.message : "Vui lòng đứng trước camera để điểm danh"
    property string lastErrorCode: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.lastPunchErrorCode : ""
    property bool isEnrolling: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.isEnrolling : false
    property bool isCaptureMode: root.isEnrolling && (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.currentStep === 2)
    property string enrollmentStatus: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.statusMessage : ""
    property real enrollmentProgress: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.progressPercent : 0.0
    property string sessionPurpose: (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.sessionPurpose) ? enrollmentController.sessionPurpose : "INITIAL_ENROLL"

    readonly property string effectiveOverlayState: {
        if (root.cameraStatus === "camera_unavailable") return "camera_unavailable"
        if (root.cameraStatus === "camera_initializing") return "camera_initializing"
        return root.recognitionState
    }

    readonly property string guidanceIcon: {
        switch (root.effectiveOverlayState) {
            case "camera_initializing": return "⏳"
            case "camera_unavailable": return "📷"
            case "ALIGNING": return "⚠"
            case "SUCCESS": return "✓"
            case "ERROR": return "✕"
            default: return "⛶"
        }
    }

    readonly property string guidanceText: {
        switch (root.effectiveOverlayState) {
            case "camera_initializing": return "Đang khởi tạo camera, vui lòng chờ..."
            case "camera_unavailable": return "Không thể kết nối camera. Vui lòng dùng Mã PIN dự phòng bên dưới."
            case "SUCCESS":
                return (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.lastPunchOfflineQueued)
                    ? "Đã lưu hàng đợi ngoại tuyến (OFFLINE_QUEUED)"
                    : "Điểm danh thành công"
            case "ERROR":
                return root.instructionMessage
                    ? (root.instructionMessage + " (hoặc dùng Mã PIN dự phòng bên dưới)")
                    : "Nhận diện chưa thành công. Vui lòng dùng Mã PIN dự phòng bên dưới."
            case "IDLE": return "Vui lòng đứng trước camera để điểm danh"
            default: return root.instructionMessage
        }
    }

    Accessible.role: Accessible.Grouping
    Accessible.name: root.effectiveOverlayState
    Accessible.description: root.guidanceText

    Connections {
        target: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel : null
        function onFrameReady() {
            root.frameCounter++
        }
    }

    Connections {
        target: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController : null
        function onDialogOpenChanged(openState) {
            root.isEnrolling = openState
            ovalCanvas.requestPaint()
        }
        function onCurrentStepChanged() {
            root.isEnrolling = (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.isEnrolling : false
            ovalCanvas.requestPaint()
        }
        function onStatusMessageChanged(msg) {
            root.enrollmentStatus = msg
            ovalCanvas.requestPaint()
        }
        function onProgressPercentChanged(val) {
            root.enrollmentProgress = val
            ovalCanvas.requestPaint()
        }
    }

    // 0. Huy hiệu định danh luồng Camera hoặc Chế độ Đăng ký / Đăng ký lại
    Rectangle {
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.margins: 24
        height: 38
        width: badgeRow.implicitWidth + (root.isEnrolling ? 28 : 0)
        radius: 19
        color: root.isEnrolling ? Theme.brandPurple : "transparent"
        z: 2

        RowLayout {
            id: badgeRow
            anchors.fill: parent
            anchors.leftMargin: root.isEnrolling ? 14 : 0
            anchors.rightMargin: root.isEnrolling ? 14 : 0
            spacing: 8

            Text {
                text: root.isEnrolling ? "👤⁺" : "📷"
                font.pixelSize: 15
                opacity: 0.9
            }

            Text {
                objectName: "cameraHeaderLabel"
                text: {
                    if (root.isEnrolling && typeof enrollmentController !== "undefined" && enrollmentController) {
                        const name = enrollmentController.employeeName ? enrollmentController.employeeName : ("ID: " + enrollmentController.employeeId)
                        const prefix = root.sessionPurpose === "RE_ENROLL" ? "ĐĂNG KÝ LẠI KHUÔN MẶT • " : "ĐĂNG KÝ MẪU KHUÔN MẶT • "
                        return prefix + name
                    }
                    return "CAMERA • " + root.kioskCode
                }
                font.family: Theme.fontFamily
                font.pixelSize: 14
                font.weight: Font.DemiBold
                color: "#FFFFFF"
                opacity: 0.95
            }
        }
    }

    // Nút Hủy đăng ký khi đang trong chế độ thu thập khuôn mặt (Bước 2)
    Rectangle {
        anchors.top: parent.top
        anchors.right: parent.right
        anchors.margins: 24
        height: 38
        width: 140
        radius: 19
        color: Qt.rgba(0, 0, 0, 0.45)
        border.color: Qt.rgba(1.0, 1.0, 1.0, 0.3)
        border.width: 1
        z: 2
        visible: root.isCaptureMode

        RowLayout {
            anchors.centerIn: parent
            spacing: 6

            Text {
                text: "✕"
                font.pixelSize: 13
                color: "#FFFFFF"
                font.bold: true
            }

            Text {
                text: "Hủy [ESC]"
                font.family: Theme.fontFamily
                font.pixelSize: 13
                font.bold: true
                color: "#FFFFFF"
            }
        }

        MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: {
                if (typeof enrollmentController !== "undefined" && enrollmentController) {
                    enrollmentController.setDialogOpen(false)
                    enrollmentController.reset()
                }
            }
        }
    }

    // Nút Thử gửi lại khi gửi 3 mẫu khuôn mặt gặp lỗi mạng tạm thời
    Rectangle {
        anchors.top: parent.top
        anchors.right: parent.right
        anchors.topMargin: 72
        anchors.rightMargin: 24
        height: 40
        width: 156
        radius: 20
        color: Theme.brandPurple
        z: 2
        visible: root.isCaptureMode && (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.hasSubmissionError)

        Text {
            anchors.centerIn: parent
            text: "Thử gửi lại"
            font.family: Theme.fontFamily
            font.pixelSize: 14
            font.bold: true
            color: "#FFFFFF"
        }

        MouseArea {
            anchors.fill: parent
            cursorShape: Qt.PointingHandCursor
            onClicked: {
                if (typeof enrollmentController !== "undefined" && enrollmentController) {
                    enrollmentController.retrySubmission()
                }
            }
        }
    }

    // 1. Luồng video camera trực tiếp
    Image {
        id: cameraFeed
        anchors.fill: parent
        fillMode: Image.PreserveAspectCrop
        source: "image://camera/live_" + root.frameCounter
        cache: false
    }

    // Khung Oval trung tâm 470 x 604 px (4-State)
    Canvas {
        id: ovalCanvas
        anchors.fill: parent

        property color strokeColor: {
            if (root.isEnrolling) {
                if (root.enrollmentProgress >= 1.0) return Theme.statusSuccess
                if (root.enrollmentStatus.indexOf("Khuôn mặt đạt chuẩn") !== -1 || root.enrollmentProgress > 0) {
                    return "#8B5CF6"
                }
                if (root.enrollmentStatus.indexOf("Vui lòng") !== -1 && root.enrollmentStatus.indexOf("nhìn vào khung") === -1) {
                    return Theme.statusAligning
                }
                return Theme.brandPurple
            }
            switch (root.effectiveOverlayState) {
                case "ALIGNING":
                    return Theme.ovalAligning
                case "SUCCESS": return Theme.ovalSuccess
                case "ERROR":
                case "camera_unavailable":
                    return Theme.ovalRejected
                default: return Theme.ovalStandby
            }
        }

        Connections {
            target: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController : null
            function onCurrentStepChanged() { ovalCanvas.requestPaint() }
            function onProgressPercentChanged() { ovalCanvas.requestPaint() }
        }

        onStrokeColorChanged: requestPaint()
        onWidthChanged: requestPaint()
        onHeightChanged: requestPaint()

        onPaint: {
            const ctx = getContext("2d");
            ctx.clearRect(0, 0, width, height);

            ctx.fillStyle = "rgba(23, 25, 29, 0.35)";
            ctx.fillRect(0, 0, width, height);

            ctx.globalCompositeOperation = "destination-out";
            const cx = width / 2;
            const cy = height * 0.40;
            const rx = Theme.ovalWidth / 2;
            const ry = Theme.ovalHeight / 2;
            ctx.beginPath();
            ctx.ellipse(cx - rx, cy - ry, rx * 2, ry * 2);
            ctx.fill();

            ctx.globalCompositeOperation = "source-over";
            ctx.beginPath();
            ctx.ellipse(cx - rx, cy - ry, rx * 2, ry * 2);
            ctx.lineWidth = 4;
            ctx.strokeStyle = ovalCanvas.strokeColor;
            ctx.stroke();
        }
    }

    // Tia quét ánh sáng tím
    Rectangle {
        id: scanBeam
        width: Theme.ovalWidth - 32
        height: 3
        anchors.horizontalCenter: parent.horizontalCenter
        radius: 1.5
        color: Theme.brandPurple
        opacity: {
            if (root.isEnrolling) {
                return 0.8
            }
            return (root.recognitionState === "IDLE" || root.recognitionState === "ALIGNING") ? 0.8 : 0
        }

        SequentialAnimation on y {
            running: scanBeam.opacity > 0
            loops: Animation.Infinite
            NumberAnimation {
                from: root.height * 0.40 - (Theme.ovalHeight / 2) + 20
                to: root.height * 0.40 + (Theme.ovalHeight / 2) - 20
                duration: 2000
                easing.type: Easing.InOutSine
            }
            NumberAnimation {
                from: root.height * 0.40 + (Theme.ovalHeight / 2) - 20
                to: root.height * 0.40 - (Theme.ovalHeight / 2) + 20
                duration: 2000
                easing.type: Easing.InOutSine
            }
        }
    }

    // 2. Dải chỉ dẫn trạng thái đáy
    Rectangle {
        id: instructionStrip
        objectName: "cameraInstructionStrip"
        width: Math.min(920, parent.width - 48)
        height: root.isEnrolling ? 130 : 110
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 28
        radius: 18
        Accessible.role: Accessible.StaticText
        Accessible.name: root.effectiveOverlayState
        Accessible.description: root.guidanceText

        color: {
            if (root.isEnrolling) {
                if (root.enrollmentStatus.indexOf("Vui lòng") !== -1 && root.enrollmentStatus.indexOf("nhìn vào khung") === -1) {
                    return Theme.statusAligningBg
                }
                return "#EEF2FF"
            }
            switch (root.effectiveOverlayState) {
                case "ALIGNING":
                    return Theme.statusAligningBg
                case "SUCCESS": return "#E8F7ED"
                case "ERROR":
                case "camera_unavailable":
                    return Theme.statusErrorBg
                default: return "#FFFFFF"
            }
        }

        Column {
            anchors.centerIn: parent
            spacing: 10
            width: parent.width - 48

            Row {
                anchors.horizontalCenter: parent.horizontalCenter
                spacing: 14

                Text {
                    objectName: "cameraGuidanceIcon"
                    anchors.verticalCenter: parent.verticalCenter
                    text: {
                        if (root.isEnrolling) {
                            if (root.enrollmentProgress >= 1.0) return "✓"
                            if (root.enrollmentStatus.indexOf("Vui lòng") !== -1 && root.enrollmentStatus.indexOf("nhìn vào khung") === -1) return "⚠"
                            return "👤⁺"
                        }
                        return root.guidanceIcon
                    }
                    font.pixelSize: 26
                    font.bold: true
                    color: {
                        if (root.isEnrolling) {
                            if (root.enrollmentProgress >= 1.0) return Theme.statusSuccess
                            if (root.enrollmentStatus.indexOf("Vui lòng") !== -1 && root.enrollmentStatus.indexOf("nhìn vào khung") === -1) return Theme.statusAligning
                            return Theme.brandPurple
                        }
                        switch (root.effectiveOverlayState) {
                            case "ALIGNING":
                                return Theme.statusAligning
                            case "SUCCESS": return Theme.statusSuccess
                            case "ERROR":
                            case "camera_unavailable":
                                return Theme.statusError
                            default: return Theme.brandPurple
                        }
                    }
                }

                Text {
                    objectName: "cameraGuidanceText"
                    anchors.verticalCenter: parent.verticalCenter
                    text: {
                        if (root.isEnrolling) {
                            return root.enrollmentStatus ? root.enrollmentStatus : "Vui lòng nhìn vào khung hình camera..."
                        }
                        return root.guidanceText
                    }
                    font.family: Theme.fontFamily
                    font.pixelSize: 20
                    font.bold: true
                    color: Theme.textPrimary
                    elide: Text.ElideRight
                }
            }

            // Thanh tiến độ thu thập ảnh mẫu khi đăng ký
            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                width: 420
                height: 8
                radius: 4
                color: Qt.rgba(0, 0, 0, 0.08)
                visible: root.isEnrolling

                Rectangle {
                    height: parent.height
                    width: parent.width * Math.min(1.0, Math.max(0.0, root.enrollmentProgress))
                    radius: 4
                    color: Theme.brandPurple

                    Behavior on width {
                        NumberAnimation { duration: 200 }
                    }
                }
            }
        }
    }

    // 2.1. Thẻ 3 Tư Thế Nổi Phía Trên Khung Oval (HUD Pose Cards)
    RowLayout {
        anchors.top: parent.top
        anchors.topMargin: 80
        anchors.horizontalCenter: parent.horizontalCenter
        width: Math.min(680, parent.width - 64)
        spacing: 12
        visible: root.isCaptureMode
        z: 10

        property string curPose: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.currentPose !== "undefined") ? enrollmentController.currentPose : "FRONTAL"
        property real prog: root.enrollmentProgress

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 52
            radius: 12
            color: parent.prog >= 0.33 ? Qt.rgba(0.082, 0.580, 0.278, 0.85) : (parent.curPose === "FRONTAL" ? Qt.rgba(0.459, 0.404, 1.0, 0.90) : Qt.rgba(0.1, 0.1, 0.15, 0.60))
            border.color: parent.curPose === "FRONTAL" ? "#FFFFFF" : Qt.rgba(1, 1, 1, 0.2)
            border.width: parent.curPose === "FRONTAL" ? 2 : 1

            RowLayout {
                anchors.centerIn: parent
                spacing: 6
                Text { text: parent.parent.parent.prog >= 0.33 ? "✓" : "1."; color: "#FFFFFF"; font.bold: true; font.pixelSize: 14 }
                Text { text: "Nhìn thẳng"; color: "#FFFFFF"; font.family: Theme.fontFamily; font.pixelSize: 14; font.bold: parent.parent.parent.curPose === "FRONTAL" }
            }
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 52
            radius: 12
            color: parent.prog >= 0.66 ? Qt.rgba(0.082, 0.580, 0.278, 0.85) : (parent.curPose === "LEFT_TILT" ? Qt.rgba(0.459, 0.404, 1.0, 0.90) : Qt.rgba(0.1, 0.1, 0.15, 0.60))
            border.color: parent.curPose === "LEFT_TILT" ? "#FFFFFF" : Qt.rgba(1, 1, 1, 0.2)
            border.width: parent.curPose === "LEFT_TILT" ? 2 : 1

            RowLayout {
                anchors.centerIn: parent
                spacing: 6
                Text { text: parent.parent.parent.prog >= 0.66 ? "✓" : "2."; color: "#FFFFFF"; font.bold: true; font.pixelSize: 14 }
                Text { text: "Nghiêng trái"; color: "#FFFFFF"; font.family: Theme.fontFamily; font.pixelSize: 14; font.bold: parent.parent.parent.curPose === "LEFT_TILT" }
            }
        }

        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 52
            radius: 12
            color: parent.prog >= 1.0 ? Qt.rgba(0.082, 0.580, 0.278, 0.85) : (parent.curPose === "RIGHT_TILT" ? Qt.rgba(0.459, 0.404, 1.0, 0.90) : Qt.rgba(0.1, 0.1, 0.15, 0.60))
            border.color: parent.curPose === "RIGHT_TILT" ? "#FFFFFF" : Qt.rgba(1, 1, 1, 0.2)
            border.width: parent.curPose === "RIGHT_TILT" ? 2 : 1

            RowLayout {
                anchors.centerIn: parent
                spacing: 6
                Text { text: parent.parent.parent.prog >= 1.0 ? "✓" : "3."; color: "#FFFFFF"; font.bold: true; font.pixelSize: 14 }
                Text { text: "Nghiêng phải"; color: "#FFFFFF"; font.family: Theme.fontFamily; font.pixelSize: 14; font.bold: parent.parent.parent.curPose === "RIGHT_TILT" }
            }
        }
    }

    // 2.2. Mũi Tên Chỉ Hướng Bên Cạnh Khung Oval
    Item {
        anchors.fill: parent
        visible: root.isCaptureMode
        z: 10

        property string curPose: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.currentPose !== "undefined") ? enrollmentController.currentPose : "FRONTAL"

        Rectangle {
            x: root.width / 2 - Theme.ovalWidth / 2 - 90
            y: root.height * 0.40 - 45
            width: 80
            height: 90
            radius: 16
            color: Qt.rgba(0.459, 0.404, 1.0, 0.85)
            visible: parent.curPose === "LEFT_TILT"

            Column {
                anchors.centerIn: parent
                spacing: 4
                Text { anchors.horizontalCenter: parent.horizontalCenter; text: "◀"; font.pixelSize: 32; color: "#FFFFFF" }
                Text { anchors.horizontalCenter: parent.horizontalCenter; text: "TRÁI"; font.pixelSize: 13; font.bold: true; color: "#FFFFFF" }
            }

            SequentialAnimation on x {
                loops: Animation.Infinite
                NumberAnimation { to: root.width / 2 - Theme.ovalWidth / 2 - 105; duration: 600; easing.type: Easing.InOutQuad }
                NumberAnimation { to: root.width / 2 - Theme.ovalWidth / 2 - 90; duration: 600; easing.type: Easing.InOutQuad }
            }
        }

        Rectangle {
            x: root.width / 2 + Theme.ovalWidth / 2 + 10
            y: root.height * 0.40 - 45
            width: 80
            height: 90
            radius: 16
            color: Qt.rgba(0.459, 0.404, 1.0, 0.85)
            visible: parent.curPose === "RIGHT_TILT"

            Column {
                anchors.centerIn: parent
                spacing: 4
                Text { anchors.horizontalCenter: parent.horizontalCenter; text: "▶"; font.pixelSize: 32; color: "#FFFFFF" }
                Text { anchors.horizontalCenter: parent.horizontalCenter; text: "PHẢI"; font.pixelSize: 13; font.bold: true; color: "#FFFFFF" }
            }

            SequentialAnimation on x {
                loops: Animation.Infinite
                NumberAnimation { to: root.width / 2 + Theme.ovalWidth / 2 + 25; duration: 600; easing.type: Easing.InOutQuad }
                NumberAnimation { to: root.width / 2 + Theme.ovalWidth / 2 + 10; duration: 600; easing.type: Easing.InOutQuad }
            }
        }
    }

    // 2.3. Thước Đo Góc Yaw Thời Gian Thực Khi Đăng Ký
    Rectangle {
        id: yawGaugeStrip
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: instructionStrip.top
        anchors.bottomMargin: 12
        width: Math.min(520, parent.width - 48)
        height: 32
        radius: 16
        color: Qt.rgba(0.1, 0.1, 0.15, 0.85)
        border.color: Qt.rgba(1, 1, 1, 0.2)
        border.width: 1
        clip: true
        visible: root.isCaptureMode
        z: 10

        property string curPose: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.currentPose !== "undefined") ? enrollmentController.currentPose : "FRONTAL"
        property real curYaw: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.currentYaw !== "undefined") ? enrollmentController.currentYaw : 0.0
        property bool matched: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.isPoseMatched !== "undefined") ? enrollmentController.isPoseMatched : false

        function yawToX(yaw) {
            return Math.min(width, Math.max(0, ((30.0 - yaw) / 60.0) * width))
        }

        Rectangle {
            height: parent.height
            color: Qt.rgba(0.063, 0.725, 0.506, 0.30)
            border.color: "#10B981"
            border.width: 1.5
            radius: 4

            property real targetLeftDeg: parent.curPose === "FRONTAL" ? 5.0 : (parent.curPose === "LEFT_TILT" ? 25.0 : -10.0)
            property real targetRightDeg: parent.curPose === "FRONTAL" ? -5.0 : (parent.curPose === "LEFT_TILT" ? 10.0 : -25.0)

            x: Math.min(yawGaugeStrip.yawToX(targetLeftDeg), yawGaugeStrip.yawToX(targetRightDeg))
            width: Math.max(16, Math.abs(yawGaugeStrip.yawToX(targetRightDeg) - yawGaugeStrip.yawToX(targetLeftDeg)))
        }

        Rectangle {
            width: 2
            height: parent.height
            x: parent.width / 2 - 1
            color: Qt.rgba(1, 1, 1, 0.45)
        }

        Text {
            anchors.left: parent.left
            anchors.leftMargin: 14
            anchors.verticalCenter: parent.verticalCenter
            text: "◀ TRÁI"
            font.family: Theme.fontFamily
            font.pixelSize: 11
            font.bold: true
            color: parent.curPose === "LEFT_TILT" ? "#10B981" : Qt.rgba(1, 1, 1, 0.45)
        }

        Text {
            anchors.right: parent.right
            anchors.rightMargin: 14
            anchors.verticalCenter: parent.verticalCenter
            text: "PHẢI ▶"
            font.family: Theme.fontFamily
            font.pixelSize: 11
            font.bold: true
            color: parent.curPose === "RIGHT_TILT" ? "#10B981" : Qt.rgba(1, 1, 1, 0.45)
        }

        Rectangle {
            width: 8
            height: parent.height - 4
            y: 2
            radius: 4
            color: parent.matched ? "#10B981" : (parent.curPose === "FRONTAL" && Math.abs(parent.curYaw) > 10.0 ? "#EF4444" : "#F59E0B")
            x: Math.min(parent.width - width, Math.max(0, yawGaugeStrip.yawToX(parent.curYaw) - width / 2))

            Behavior on x {
                NumberAnimation { duration: 60; easing.type: Easing.OutQuad }
            }
        }
    }

    // 3. Thiệp kết quả điểm danh nổi bật (hiển thị khi SUCCESS, bao gồm cả OFFLINE_QUEUED)
    PortraitResultCard {
        id: resultCard
        objectName: "portraitResultCard"
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: instructionStrip.top
        anchors.bottomMargin: 16
        visible: root.recognitionState === "SUCCESS"
        opacity: visible ? 1.0 : 0.0

        Behavior on opacity {
            NumberAnimation { duration: 250; easing.type: Easing.OutQuad }
        }
    }
}
