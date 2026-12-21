// Implements: FR-06, FR-07, UI-22, ADR-0001
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../theme"
import "../components"

Item {
    id: root
    anchors.fill: parent
    z: 1000
    visible: root.isOpen || root.opacity > 0
    opacity: 0.0

    property bool isOpen: false
    property bool isCaptureStep: (typeof enrollmentController !== "undefined" && enrollmentController) ? (enrollmentController.isEnrolling && enrollmentController.currentStep === 2) : false
    property string sessionPurpose: (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.sessionPurpose) ? enrollmentController.sessionPurpose : "INITIAL_ENROLL"
    property var enrollmentSessionId: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.enrollmentSessionId !== "undefined") ? enrollmentController.enrollmentSessionId : 0
    property string expiresAt: (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.expiresAt) ? enrollmentController.expiresAt : ""
    property bool kioskUnauthorized: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.kioskUnauthorized : false

    onIsOpenChanged: {
        if (isOpen) {
            cardItem.forceActiveFocus()
            inactivityTimer.restart()
        } else if (!isCaptureStep) {
            inactivityTimer.stop()
        }
    }

    Timer {
        id: inactivityTimer
        objectName: "inactivityTimer"
        interval: 45000
        repeat: false
        running: root.isOpen || root.isCaptureStep
        onTriggered: {
            root.close()
            if (typeof kioskViewModel !== "undefined" && kioskViewModel && typeof kioskViewModel.setStandby === "function") {
                kioskViewModel.setStandby(true)
            }
        }
    }

    function resetInactivityTimer() {
        if (root.isOpen || root.isCaptureStep) {
            inactivityTimer.restart()
        }
    }

    function open() {
        if (typeof enrollmentController !== "undefined" && enrollmentController) {
            if (enrollmentController.currentStep === 3 || enrollmentController.currentStep === 2) {
                enrollmentController.reset()
            }
            enrollmentController.setDialogOpen(true)
            enrollmentController.clearOtp()
        }
        isOpen = true
        opacity = 1.0
        inactivityTimer.restart()
        cardItem.forceActiveFocus()
    }

    function close() {
        isOpen = false
        opacity = 0.0
        inactivityTimer.stop()
        if (typeof enrollmentController !== "undefined" && enrollmentController) {
            enrollmentController.setDialogOpen(false)
            enrollmentController.reset()
        }
    }

    function hideForCapture() {
        isOpen = false
        opacity = 0.0
    }

    function showForCompletion() {
        isOpen = true
        opacity = 1.0
        cardItem.forceActiveFocus()
    }

    Behavior on opacity {
        NumberAnimation { duration: 220; easing.type: Easing.OutCubic }
    }

    Connections {
        target: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController : null

        function onDialogOpenChanged(openState) {
            if (!openState) {
                root.isOpen = false
                root.opacity = 0.0
            }
        }

        function onCurrentStepChanged(step) {
            root.resetInactivityTimer()
            if (step === 1) {
                if (typeof enrollmentController !== "undefined" && enrollmentController && enrollmentController.isDialogOpen) {
                    root.isOpen = true
                    root.opacity = 1.0
                    cardItem.forceActiveFocus()
                } else {
                    root.isOpen = false
                    root.opacity = 0.0
                }
            } else if (step === 2) {
                root.hideForCapture()
            } else if (step === 3) {
                root.showForCompletion()
            }
        }

        function onPoseIndexChanged() {
            root.resetInactivityTimer()
        }

        function onStatusMessageChanged() {
            root.resetInactivityTimer()
        }
    }

    // 1. Backdrop Overlay
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, 0.65)

        MouseArea {
            anchors.fill: parent
            onClicked: root.close()
        }
    }

    // 2. Thẻ Card Modal chính giữa (800 x 1280)
    Rectangle {
        id: cardItem
        objectName: "enrollmentCard"
        width: 800
        height: 1280
        anchors.centerIn: parent
        radius: 24
        color: "#FFFFFF"
        border.color: "#E5E7EB"
        border.width: 1
        clip: true

        Rectangle {
            anchors.fill: parent
            anchors.topMargin: 16
            radius: 24
            color: Qt.rgba(0, 0, 0, 0.20)
            z: -1
        }

        MouseArea {
            anchors.fill: parent
            onClicked: {
                cardItem.forceActiveFocus()
                root.resetInactivityTimer()
            }
        }

        focus: true
        Keys.onPressed: function(event) {
            root.resetInactivityTimer()
            const isDigitKey = (event.key >= Qt.Key_0 && event.key <= Qt.Key_9);
            const isDigitText = (event.text && event.text.length === 1 && event.text >= "0" && event.text <= "9");
            if (isDigitKey || isDigitText) {
                const digit = isDigitText ? event.text : String(event.key - Qt.Key_0)
                if (!root.kioskUnauthorized && typeof enrollmentController !== "undefined" && enrollmentController) {
                    enrollmentController.appendOtpDigit(digit)
                    if (enrollmentController.currentOtp.length === 6) {
                        enrollmentController.verifyOtp()
                    }
                }
                event.accepted = true
            } else if (event.key === Qt.Key_Backspace) {
                if (typeof enrollmentController !== "undefined" && enrollmentController) {
                    enrollmentController.backspaceOtp()
                }
                event.accepted = true
            } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
                if (!root.kioskUnauthorized && typeof enrollmentController !== "undefined" && enrollmentController) {
                    enrollmentController.verifyOtp()
                }
                event.accepted = true
            } else if (event.key === Qt.Key_Escape) {
                root.close()
                event.accepted = true
            }
        }

        ColumnLayout {
            anchors.fill: parent
            anchors.margins: 40
            spacing: 22

            // ================= 1. HEADER MODAL =================
            RowLayout {
                Layout.fillWidth: true
                spacing: 12

                Text {
                    objectName: "enrollmentModalTitle"
                    text: root.sessionPurpose === "RE_ENROLL" ? "Đăng ký lại khuôn mặt" : "Đăng ký khuôn mặt mới"
                    font.family: Theme.fontFamily
                    font.pixelSize: 30
                    font.bold: true
                    color: "#111827"
                }

                Rectangle {
                    objectName: "sessionPurposeBadge"
                    visible: root.enrollmentSessionId > 0 || root.sessionPurpose === "RE_ENROLL"
                    Layout.preferredHeight: 28
                    Layout.preferredWidth: purposeTxt.implicitWidth + 20
                    radius: 14
                    color: root.sessionPurpose === "RE_ENROLL" ? "#FEF3C7" : "#EEF2FF"
                    border.color: root.sessionPurpose === "RE_ENROLL" ? "#F59E0B" : Theme.brandPurple
                    border.width: 1

                    Text {
                        id: purposeTxt
                        anchors.centerIn: parent
                        text: root.sessionPurpose
                        font.family: Theme.fontFamily
                        font.pixelSize: 12
                        font.bold: true
                        color: root.sessionPurpose === "RE_ENROLL" ? "#B45309" : Theme.brandPurple
                    }
                }

                Item { Layout.fillWidth: true }

                Rectangle {
                    Layout.preferredWidth: 48
                    Layout.preferredHeight: 48
                    radius: 14
                    color: mouseClose.pressed ? "#E5E7EB" : "#F3F4F6"

                    Text {
                        anchors.centerIn: parent
                        text: "✕"
                        font.pixelSize: 20
                        font.bold: true
                        color: "#6B7280"
                    }

                    MouseArea {
                        id: mouseClose
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.close()
                    }
                }
            }

            // Thông tin phiên đăng ký (`enrollmentSessionId`, `expiresAt`)
            Rectangle {
                objectName: "sessionMetadataBanner"
                visible: root.enrollmentSessionId > 0 || root.expiresAt !== ""
                Layout.fillWidth: true
                Layout.preferredHeight: 38
                radius: 10
                color: "#F8FAFC"
                border.color: "#E2E8F0"
                border.width: 1

                Text {
                    anchors.centerIn: parent
                    text: {
                        let parts = []
                        if (root.enrollmentSessionId > 0) parts.push("Phiên #" + root.enrollmentSessionId)
                        if (root.expiresAt !== "") parts.push("Hết hạn: " + root.expiresAt)
                        return parts.join(" • ")
                    }
                    font.family: Theme.fontFamily
                    font.pixelSize: 13
                    font.weight: Font.DemiBold
                    color: "#475569"
                }
            }

            // ================= 2. THANH TABS 3 BƯỚC =================
            RowLayout {
                Layout.fillWidth: true
                spacing: 14

                property int curStep: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.currentStep : 1

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 52
                    radius: 12
                    color: parent.curStep === 1 ? "#EEF2FF" : "#F5F6F8"

                    RowLayout {
                        anchors.centerIn: parent
                        spacing: 10

                        Rectangle {
                            Layout.preferredWidth: 28
                            Layout.preferredHeight: 28
                            radius: 14
                            color: parent.parent.parent.curStep === 1 ? Theme.brandPurple : "#D1D5DB"

                            Text {
                                anchors.centerIn: parent
                                text: "1"
                                font.family: Theme.fontFamily
                                font.pixelSize: 15
                                font.bold: true
                                color: parent.parent.parent.parent.curStep === 1 ? "#FFFFFF" : "#111827"
                            }
                        }

                        Text {
                            text: "Xác thực"
                            font.family: Theme.fontFamily
                            font.pixelSize: 18
                            font.bold: parent.parent.parent.curStep === 1
                            color: parent.parent.parent.curStep === 1 ? Theme.brandPurple : "#4B5563"
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 52
                    radius: 12
                    color: parent.curStep === 2 ? "#EEF2FF" : "#F5F6F8"

                    RowLayout {
                        anchors.centerIn: parent
                        spacing: 10

                        Rectangle {
                            Layout.preferredWidth: 28
                            Layout.preferredHeight: 28
                            radius: 14
                            color: parent.parent.parent.curStep === 2 ? Theme.brandPurple : "#D1D5DB"

                            Text {
                                anchors.centerIn: parent
                                text: "2"
                                font.family: Theme.fontFamily
                                font.pixelSize: 15
                                font.bold: true
                                color: parent.parent.parent.parent.curStep === 2 ? "#FFFFFF" : "#111827"
                            }
                        }

                        Text {
                            text: "Căn chỉnh"
                            font.family: Theme.fontFamily
                            font.pixelSize: 18
                            font.bold: parent.parent.parent.curStep === 2
                            color: parent.parent.parent.curStep === 2 ? Theme.brandPurple : "#4B5563"
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 52
                    radius: 12
                    color: parent.curStep === 3 ? "#EEF2FF" : "#F5F6F8"

                    RowLayout {
                        anchors.centerIn: parent
                        spacing: 10

                        Rectangle {
                            Layout.preferredWidth: 28
                            Layout.preferredHeight: 28
                            radius: 14
                            color: parent.parent.parent.curStep === 3 ? Theme.brandPurple : "#D1D5DB"

                            Text {
                                anchors.centerIn: parent
                                text: "3"
                                font.family: Theme.fontFamily
                                font.pixelSize: 15
                                font.bold: true
                                color: parent.parent.parent.parent.curStep === 3 ? "#FFFFFF" : "#111827"
                            }
                        }

                        Text {
                            text: "Hoàn tất"
                            font.family: Theme.fontFamily
                            font.pixelSize: 18
                            font.bold: parent.parent.parent.curStep === 3
                            color: parent.parent.parent.curStep === 3 ? Theme.brandPurple : "#4B5563"
                        }
                    }
                }
            }

            // ================= 3. BƯỚC 1: NHẬP MÃ XÁC THỰC OTP =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 20
                visible: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.currentStep === 1 : true

                ColumnLayout {
                    spacing: 6
                    Text {
                        text: "Nhập mã xác thực"
                        font.family: Theme.fontFamily
                        font.pixelSize: 22
                        font.bold: true
                        color: "#111827"
                    }

                    Text {
                        text: "Nhập mã kích hoạt OTP gồm 6 chữ số do Cổng Web cung cấp."
                        font.family: Theme.fontFamily
                        font.pixelSize: 16
                        color: "#6B7280"
                    }
                }

                RowLayout {
                    Layout.alignment: Qt.AlignHCenter
                    spacing: 14

                    property string rawOtp: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.currentOtp : ""

                    Repeater {
                        model: 6
                        delegate: Rectangle {
                            id: otpBox
                            Layout.preferredWidth: 96
                            Layout.preferredHeight: 96
                            radius: 16
                            color: "#FFFFFF"

                            property string currentDigit: (parent.rawOtp.length > index) ? parent.rawOtp[index] : ""
                            property bool isActiveBox: (parent.rawOtp.length === index)

                            border.color: isActiveBox ? Theme.brandPurple : (currentDigit.length > 0 ? "#6366F1" : "#E5E7EB")
                            border.width: isActiveBox ? 2.5 : (currentDigit.length > 0 ? 2 : 1.5)

                            Text {
                                anchors.centerIn: parent
                                text: otpBox.currentDigit
                                font.family: Theme.fontFamily
                                font.pixelSize: 38
                                font.bold: true
                                color: "#111827"
                                visible: otpBox.currentDigit.length > 0
                            }

                            Rectangle {
                                anchors.centerIn: parent
                                width: 2
                                height: 36
                                color: Theme.brandPurple
                                visible: otpBox.isActiveBox && (otpBox.currentDigit.length === 0)

                                SequentialAnimation on opacity {
                                    loops: Animation.Infinite
                                    PropertyAnimation { to: 0.0; duration: 500 }
                                    PropertyAnimation { to: 1.0; duration: 500 }
                                }
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: {
                                    cardItem.forceActiveFocus()
                                    root.resetInactivityTimer()
                                }
                            }
                        }
                    }
                }

                VirtualKeypad {
                    Layout.fillWidth: true
                    Layout.topMargin: 6
                    enabled: !root.kioskUnauthorized
                    opacity: enabled ? 1.0 : 0.4
                    onDigitClicked: (digit) => {
                        root.resetInactivityTimer()
                        if (typeof enrollmentController !== "undefined" && enrollmentController) {
                            enrollmentController.appendOtpDigit(digit)
                            if (enrollmentController.currentOtp.length === 6) {
                                enrollmentController.verifyOtp()
                            }
                        }
                    }
                    onBackspaceClicked: {
                        root.resetInactivityTimer()
                        if (typeof enrollmentController !== "undefined" && enrollmentController) {
                            enrollmentController.backspaceOtp()
                        }
                    }
                    onClearClicked: {
                        root.resetInactivityTimer()
                        if (typeof enrollmentController !== "undefined" && enrollmentController) {
                            enrollmentController.clearOtp()
                        }
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 64
                    radius: 14
                    property bool canVerify: !root.kioskUnauthorized && ((typeof enrollmentController !== "undefined" && enrollmentController) ? (enrollmentController.currentOtp.length === 6 && !enrollmentController.isVerifyingOtp) : false)
                    color: canVerify ? (mouseVerify.pressed ? Qt.darker(Theme.brandPurple, 1.15) : Theme.brandPurple) : "#E0E7FF"

                    RowLayout {
                        anchors.centerIn: parent
                        spacing: 8

                        Text {
                            text: "Xác thực mã OTP"
                            font.family: Theme.fontFamily
                            font.pixelSize: 20
                            font.bold: true
                            color: parent.parent.canVerify ? "#FFFFFF" : "#6366F1"
                        }
                    }

                    MouseArea {
                        id: mouseVerify
                        anchors.fill: parent
                        enabled: parent.canVerify
                        cursorShape: parent.canVerify ? Qt.PointingHandCursor : Qt.ArrowCursor
                        onClicked: {
                            root.resetInactivityTimer()
                            if (typeof enrollmentController !== "undefined" && enrollmentController) {
                                enrollmentController.verifyOtp()
                            }
                        }
                    }
                }

                Text {
                    objectName: "enrollmentStatusMessage"
                    Layout.alignment: Qt.AlignHCenter
                    Layout.fillWidth: true
                    horizontalAlignment: Text.AlignHCenter
                    wrapMode: Text.WordWrap
                    property string errCode: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.errorCode !== "undefined") ? enrollmentController.errorCode : ""
                    property bool isErr: root.kioskUnauthorized || errCode !== "" || text.indexOf("lỗi") >= 0 || text.indexOf("không") >= 0 || text.indexOf("khóa") >= 0
                    text: root.kioskUnauthorized
                        ? "KIOSK_UNAUTHORIZED: Trạm chưa được cấp phép xác thực OTP."
                        : ((typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.statusMessage : "")
                    font.family: Theme.fontFamily
                    font.pixelSize: 15
                    font.bold: isErr
                    color: isErr ? "#EF4444" : "#6B7280"
                }

                RowLayout {
                    Layout.alignment: Qt.AlignHCenter
                    spacing: 8
                    visible: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.isDevMode : false

                    Text {
                        text: "Mã mẫu thử nghiệm:"
                        font.family: Theme.fontFamily
                        font.pixelSize: 14
                        color: "#9CA3AF"
                    }

                    Rectangle {
                        Layout.preferredHeight: 28
                        Layout.preferredWidth: 80
                        radius: 6
                        color: "#F3F4F6"

                        Text {
                            anchors.centerIn: parent
                            text: "482619"
                            font.family: Theme.fontFamily
                            font.pixelSize: 14
                            font.bold: true
                            color: Theme.brandPurple
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: {
                                if (typeof enrollmentController !== "undefined" && enrollmentController) {
                                    enrollmentController.clearOtp()
                                    for (let i = 0; i < "482619".length; i++) {
                                        enrollmentController.appendOtpDigit("482619"[i])
                                    }
                                    enrollmentController.verifyOtp()
                                }
                            }
                        }
                    }
                }
            }

            // ================= 4. BƯỚC 2: CĂN CHỈNH CAMERA & ĐA TƯ THẾ =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 20
                visible: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.currentStep === 2 : false

                property string curPose: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.currentPose !== "undefined") ? enrollmentController.currentPose : "FRONTAL"
                property real curYaw: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.currentYaw !== "undefined") ? enrollmentController.currentYaw : 0.0
                property bool matched: (typeof enrollmentController !== "undefined" && enrollmentController && typeof enrollmentController.isPoseMatched !== "undefined") ? enrollmentController.isPoseMatched : false
                property real prog: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.progressPercent : 0.0

                RowLayout {
                    Layout.fillWidth: true
                    spacing: 12

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 58
                        radius: 12
                        color: parent.parent.prog >= 0.33 ? "#DEF7EC" : (parent.parent.curPose === "FRONTAL" ? "#EEF2FF" : "#F5F6F8")
                        border.color: parent.parent.prog >= 0.33 ? "#31C48D" : (parent.parent.curPose === "FRONTAL" ? Theme.brandPurple : "#E5E7EB")
                        border.width: parent.parent.curPose === "FRONTAL" ? 2 : 1

                        RowLayout {
                            anchors.centerIn: parent
                            spacing: 8
                            Text {
                                text: parent.parent.parent.parent.prog >= 0.33 ? "✓" : "1"
                                font.bold: true
                                color: parent.parent.parent.parent.prog >= 0.33 ? "#0E9F6E" : (parent.parent.parent.parent.curPose === "FRONTAL" ? Theme.brandPurple : "#6B7280")
                            }
                            Text {
                                text: "Nhìn thẳng"
                                font.family: Theme.fontFamily
                                font.pixelSize: 14
                                font.bold: parent.parent.parent.parent.curPose === "FRONTAL"
                                color: parent.parent.parent.parent.prog >= 0.33 ? "#0E9F6E" : (parent.parent.parent.parent.curPose === "FRONTAL" ? Theme.brandPurple : "#4B5563")
                            }
                        }
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 58
                        radius: 12
                        color: parent.parent.prog >= 0.66 ? "#DEF7EC" : (parent.parent.curPose === "LEFT_TILT" ? "#EEF2FF" : "#F5F6F8")
                        border.color: parent.parent.prog >= 0.66 ? "#31C48D" : (parent.parent.curPose === "LEFT_TILT" ? Theme.brandPurple : "#E5E7EB")
                        border.width: parent.parent.curPose === "LEFT_TILT" ? 2 : 1

                        RowLayout {
                            anchors.centerIn: parent
                            spacing: 8
                            Text {
                                text: parent.parent.parent.parent.prog >= 0.66 ? "✓" : "2"
                                font.bold: true
                                color: parent.parent.parent.parent.prog >= 0.66 ? "#0E9F6E" : (parent.parent.parent.parent.curPose === "LEFT_TILT" ? Theme.brandPurple : "#6B7280")
                            }
                            Text {
                                text: "Nghiêng trái"
                                font.family: Theme.fontFamily
                                font.pixelSize: 14
                                font.bold: parent.parent.parent.parent.curPose === "LEFT_TILT"
                                color: parent.parent.parent.parent.prog >= 0.66 ? "#0E9F6E" : (parent.parent.parent.parent.curPose === "LEFT_TILT" ? Theme.brandPurple : "#4B5563")
                            }
                        }
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 58
                        radius: 12
                        color: parent.parent.prog >= 1.0 ? "#DEF7EC" : (parent.parent.curPose === "RIGHT_TILT" ? "#EEF2FF" : "#F5F6F8")
                        border.color: parent.parent.prog >= 1.0 ? "#31C48D" : (parent.parent.curPose === "RIGHT_TILT" ? Theme.brandPurple : "#E5E7EB")
                        border.width: parent.parent.curPose === "RIGHT_TILT" ? 2 : 1

                        RowLayout {
                            anchors.centerIn: parent
                            spacing: 8
                            Text {
                                text: parent.parent.parent.parent.prog >= 1.0 ? "✓" : "3"
                                font.bold: true
                                color: parent.parent.parent.parent.prog >= 1.0 ? "#0E9F6E" : (parent.parent.parent.parent.curPose === "RIGHT_TILT" ? Theme.brandPurple : "#6B7280")
                            }
                            Text {
                                text: "Nghiêng phải"
                                font.family: Theme.fontFamily
                                font.pixelSize: 14
                                font.bold: parent.parent.parent.parent.curPose === "RIGHT_TILT"
                                color: parent.parent.parent.parent.prog >= 1.0 ? "#0E9F6E" : (parent.parent.parent.parent.curPose === "RIGHT_TILT" ? Theme.brandPurple : "#4B5563")
                            }
                        }
                    }
                }

                Item {
                    Layout.alignment: Qt.AlignHCenter
                    Layout.preferredWidth: 200
                    Layout.preferredHeight: 200

                    Rectangle {
                        anchors.centerIn: parent
                        width: 170
                        height: 170
                        radius: 85
                        color: "#EEF2FF"
                        border.color: parent.parent.matched ? Theme.statusSuccess : Theme.brandPurple
                        border.width: 4
                        clip: true

                        Image {
                            anchors.fill: parent
                            fillMode: Image.PreserveAspectCrop
                            source: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? "image://camera?id=" + kioskViewModel.frameTick : ""
                            cache: false
                        }
                    }

                    Text {
                        anchors.left: parent.left
                        anchors.verticalCenter: parent.verticalCenter
                        text: "◀"
                        font.pixelSize: 30
                        color: Theme.brandPurple
                        visible: parent.parent.curPose === "LEFT_TILT"
                        SequentialAnimation on opacity {
                            loops: Animation.Infinite
                            PropertyAnimation { to: 0.3; duration: 600 }
                            PropertyAnimation { to: 1.0; duration: 600 }
                        }
                    }

                    Text {
                        anchors.right: parent.right
                        anchors.verticalCenter: parent.verticalCenter
                        text: "▶"
                        font.pixelSize: 30
                        color: Theme.brandPurple
                        visible: parent.parent.curPose === "RIGHT_TILT"
                        SequentialAnimation on opacity {
                            loops: Animation.Infinite
                            PropertyAnimation { to: 0.3; duration: 600 }
                            PropertyAnimation { to: 1.0; duration: 600 }
                        }
                    }
                }

                ColumnLayout {
                    Layout.alignment: Qt.AlignHCenter
                    spacing: 6

                    Rectangle {
                        id: yawGauge
                        Layout.preferredWidth: 480
                        Layout.preferredHeight: 28
                        radius: 14
                        color: "#F3F4F6"
                        border.color: "#E5E7EB"
                        border.width: 1
                        clip: true

                        function yawToX(yaw) {
                            return Math.min(width, Math.max(0, ((30.0 - yaw) / 60.0) * width))
                        }

                        Rectangle {
                            id: targetZone
                            height: parent.height
                            color: Qt.rgba(0.063, 0.725, 0.506, 0.25)
                            border.color: "#10B981"
                            border.width: 1.5
                            radius: 4

                            property real targetLeftDeg: parent.parent.parent.curPose === "FRONTAL" ? 5.0 : (parent.parent.parent.curPose === "LEFT_TILT" ? 25.0 : -10.0)
                            property real targetRightDeg: parent.parent.parent.curPose === "FRONTAL" ? -5.0 : (parent.parent.parent.curPose === "LEFT_TILT" ? 10.0 : -25.0)

                            x: Math.min(yawGauge.yawToX(targetLeftDeg), yawGauge.yawToX(targetRightDeg))
                            width: Math.max(16, Math.abs(yawGauge.yawToX(targetRightDeg) - yawGauge.yawToX(targetLeftDeg)))
                        }

                        Rectangle {
                            width: 2
                            height: parent.height
                            x: parent.width / 2 - 1
                            color: "#9CA3AF"
                        }

                        Rectangle {
                            width: 8
                            height: parent.height - 4
                            y: 2
                            radius: 4
                            color: parent.parent.parent.matched ? "#10B981" : (parent.parent.parent.curPose === "FRONTAL" && Math.abs(parent.parent.parent.curYaw) > 10.0 ? "#EF4444" : "#F59E0B")
                            x: Math.min(parent.width - width, Math.max(0, yawGauge.yawToX(parent.parent.parent.curYaw) - width / 2))

                            Behavior on x {
                                NumberAnimation { duration: 60; easing.type: Easing.OutQuad }
                            }
                        }
                    }

                    RowLayout {
                        Layout.preferredWidth: 480
                        Text { text: "◀ TRÁI (Nghiêng trái)"; font.pixelSize: 11; font.bold: parent.parent.curPose === "LEFT_TILT"; color: parent.parent.curPose === "LEFT_TILT" ? "#10B981" : "#9CA3AF" }
                        Item { Layout.fillWidth: true }
                        Text {
                            text: "Góc Yaw: " + (parent.parent.parent.curYaw >= 0 ? "+" : "") + parent.parent.parent.curYaw.toFixed(1) + "°"
                            font.family: Theme.fontFamily
                            font.pixelSize: 13
                            font.bold: true
                            color: parent.parent.parent.matched ? "#10B981" : "#4B5563"
                        }
                        Item { Layout.fillWidth: true }
                        Text { text: "PHẢI (Nghiêng phải) ▶"; font.pixelSize: 11; font.bold: parent.parent.curPose === "RIGHT_TILT"; color: parent.parent.curPose === "RIGHT_TILT" ? "#10B981" : "#9CA3AF" }
                    }
                }

                Text {
                    Layout.alignment: Qt.AlignHCenter
                    text: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.statusMessage : ""
                    font.family: Theme.fontFamily
                    font.pixelSize: 16
                    font.bold: true
                    color: parent.matched ? Theme.statusSuccess : Theme.textPrimary
                    horizontalAlignment: Text.AlignHCenter
                }

                ProgressBar {
                    Layout.alignment: Qt.AlignHCenter
                    Layout.preferredWidth: 480
                    Layout.preferredHeight: 10
                    value: parent.prog
                }

                Rectangle {
                    Layout.alignment: Qt.AlignHCenter
                    Layout.preferredWidth: 320
                    Layout.preferredHeight: 48
                    radius: 12
                    color: "#F3F4F6"
                    visible: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.isDevMode : false

                    Text {
                        anchors.centerIn: parent
                        text: "Bấm để hoàn tất bước chụp ảnh (Demo)"
                        font.family: Theme.fontFamily
                        font.pixelSize: 14
                        font.bold: true
                        color: Theme.brandPurple
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: {
                            if (typeof enrollmentController !== "undefined" && enrollmentController) {
                                if (typeof enrollmentController.completeCaptureStep === "function") {
                                    enrollmentController.completeCaptureStep()
                                } else {
                                    enrollmentController.setCurrentStep(3)
                                }
                            }
                        }
                    }
                }
            }

            // ================= 5. BƯỚC 3: HOÀN TẤT ĐĂNG KÝ =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 28
                visible: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.currentStep === 3 : false

                Item { Layout.preferredHeight: 40 }

                Rectangle {
                    Layout.alignment: Qt.AlignHCenter
                    Layout.preferredWidth: 130
                    Layout.preferredHeight: 130
                    radius: 65
                    color: "#DEF7EC"
                    border.color: "#31C48D"
                    border.width: 3

                    Text {
                        anchors.centerIn: parent
                        text: "✓"
                        font.pixelSize: 64
                        font.bold: true
                        color: "#0E9F6E"
                    }
                }

                Text {
                    objectName: "enrollmentCompletedTitle"
                    Layout.alignment: Qt.AlignHCenter
                    text: root.sessionPurpose === "RE_ENROLL" ? "Đăng ký lại khuôn mặt thành công!" : "Đăng ký khuôn mặt thành công!"
                    font.family: Theme.fontFamily
                    font.pixelSize: 26
                    font.bold: true
                    color: "#111827"
                }

                Text {
                    Layout.alignment: Qt.AlignHCenter
                    text: (typeof enrollmentController !== "undefined" && enrollmentController) ? enrollmentController.statusMessage : "Dữ liệu khuôn mặt đã được cập nhật thành công."
                    font.family: Theme.fontFamily
                    font.pixelSize: 17
                    color: "#6B7280"
                }

                Item { Layout.preferredHeight: 20 }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 64
                    radius: 14
                    color: Theme.brandPurple

                    Text {
                        anchors.centerIn: parent
                        text: "Hoàn tất & Quay về màn hình chính"
                        font.family: Theme.fontFamily
                        font.pixelSize: 18
                        font.bold: true
                        color: "#FFFFFF"
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.close()
                    }
                }
            }

            Item { Layout.fillHeight: true }

            // ================= 6. FOOTER: HỦY ĐĂNG KÝ =================
            Item {
                Layout.alignment: Qt.AlignHCenter
                Layout.preferredWidth: 220
                Layout.preferredHeight: 48

                Text {
                    anchors.centerIn: parent
                    text: "Hủy đăng ký • Esc"
                    font.family: Theme.fontFamily
                    font.pixelSize: 16
                    font.weight: Font.DemiBold
                    color: "#6B7280"
                }

                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.close()
                }
            }
        }
    }
}
