// Implements: FR-03, FR-05, FR-13, UI-21, ADR-0005
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Layouts
import "../theme"
import "../components"

Item {
    id: root
    anchors.fill: parent
    z: 1000
    visible: root.isOpen || opacity > 0
    opacity: 0.0

    property bool isOpen: false
    property string activeField: "pin" // "empId" or "pin"
    property bool isOffline: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? !kioskViewModel.isOnline : false
    property bool offlineCacheExpired: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.offlineCacheExpired : false
    property bool kioskUnauthorized: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.kioskUnauthorized : false
    property bool hasOfflinePinVault: (typeof pinController !== "undefined" && pinController && typeof pinController.hasOfflinePinVault !== "undefined")
        ? pinController.hasOfflinePinVault
        : ((typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.hasOfflinePinVault : false)
    readonly property bool offlinePinAllowed: !root.isOffline || (root.hasOfflinePinVault && !root.offlineCacheExpired)
    readonly property bool pinBlocked: root.kioskUnauthorized || !root.offlinePinAllowed

    onIsOpenChanged: {
        if (isOpen) {
            cardItem.forceActiveFocus()
            inactivityTimer.restart()
        } else {
            inactivityTimer.stop()
        }
    }

    Timer {
        id: inactivityTimer
        objectName: "inactivityTimer"
        interval: 30000
        repeat: false
        running: root.isOpen
        onTriggered: {
            root.close()
            if (typeof kioskViewModel !== "undefined" && kioskViewModel && typeof kioskViewModel.setStandby === "function") {
                kioskViewModel.setStandby(true)
            }
        }
    }

    function resetInactivityTimer() {
        if (root.isOpen) {
            inactivityTimer.restart()
        }
    }

    function employeeCodeText() {
        return (typeof pinController !== "undefined" && pinController) ? pinController.employeeCode : ""
    }
    function setEmployeeCodeText(value) {
        if (typeof pinController !== "undefined" && pinController)
            pinController.setEmployeeCode(value)
    }

    function open() {
        isOpen = true
        opacity = 1.0
        if (typeof pinController !== "undefined" && pinController) {
            pinController.clear()
            pinController.setDialogOpen(true)
        }
        inactivityTimer.restart()
        cardItem.forceActiveFocus()
    }

    function close() {
        inactivityTimer.stop()
        isOpen = false
        opacity = 0.0
        if (typeof pinController !== "undefined" && pinController) {
            pinController.setDialogOpen(false)
            pinController.clear()
        }
    }

    Behavior on opacity {
        NumberAnimation { duration: 220; easing.type: Easing.OutCubic }
    }

    Connections {
        target: (typeof pinController !== "undefined" && pinController) ? pinController : null

        function onVerificationSucceeded() {
            root.close()
        }

        function onPinChanged() {
            root.resetInactivityTimer()
        }

        function onEmployeeCodeChanged() {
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

    // 2. Thẻ Card Dialog chính giữa (800 x 1200)
    Rectangle {
        id: cardItem
        width: 800
        height: 1200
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
            var isDigitKey = (event.key >= Qt.Key_0 && event.key <= Qt.Key_9);
            var isDigitText = (event.text && event.text.length === 1 && event.text >= "0" && event.text <= "9");
            var isEmpCodeChar = (event.text && event.text.length === 1 && /^[A-Za-z0-9_-]$/.test(event.text));
            if (root.activeField === "empId" && (isEmpCodeChar || isDigitKey)) {
                var ch = isEmpCodeChar ? event.text : String(event.key - Qt.Key_0)
                root.setEmployeeCodeText(root.employeeCodeText() + ch)
                event.accepted = true
            } else if (root.activeField !== "empId" && (isDigitKey || isDigitText)) {
                var digit = isDigitText ? event.text : String(event.key - Qt.Key_0)
                if (!root.pinBlocked && typeof pinController !== "undefined" && pinController) {
                    pinController.appendDigit(digit)
                }
                event.accepted = true
            } else if (event.key === Qt.Key_Backspace) {
                if (root.activeField === "empId") {
                    root.setEmployeeCodeText(root.employeeCodeText().slice(0, -1))
                } else if (typeof pinController !== "undefined" && pinController) {
                    pinController.backspace()
                }
                event.accepted = true
            } else if (event.key === Qt.Key_Tab) {
                root.activeField = (root.activeField === "empId") ? "pin" : "empId"
                event.accepted = true
            } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
                if (root.activeField === "empId") {
                    root.activeField = "pin"
                } else if (!root.pinBlocked && typeof pinController !== "undefined" && pinController) {
                    pinController.submitPin()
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
            spacing: 20

            // ================= 1. HEADER DIALOG =================
            RowLayout {
                Layout.fillWidth: true

                ColumnLayout {
                    spacing: 6
                    RowLayout {
                        spacing: 12
                        Text {
                            text: "Điểm danh bằng PIN"
                            font.family: Theme.fontFamily
                            font.pixelSize: 32
                            font.bold: true
                            color: Theme.textPrimary
                        }

                        // Huy hiệu chế độ Offline PIN Vault
                        Rectangle {
                            objectName: "offlineVaultBadge"
                            visible: root.isOffline && root.hasOfflinePinVault && !root.offlineCacheExpired && !root.kioskUnauthorized
                            Layout.preferredHeight: 30
                            Layout.preferredWidth: vaultTxt.implicitWidth + 20
                            radius: 15
                            color: Theme.statusWarningBg
                            border.color: Theme.statusWarning
                            border.width: 1

                            Text {
                                id: vaultTxt
                                anchors.centerIn: parent
                                text: "Offline PIN Vault"
                                font.family: Theme.fontFamily
                                font.pixelSize: 13
                                font.bold: true
                                color: Theme.statusWarning
                            }
                        }
                    }

                    Text {
                        text: root.isOffline && root.hasOfflinePinVault
                            ? "Ngoại tuyến: Xác thực qua Device-Bound Offline PIN Vault và tự đồng bộ khi có mạng."
                            : "Nhập mã số nhân viên và mã PIN cá nhân 6 chữ số của bạn."
                        font.family: Theme.fontFamily
                        font.pixelSize: 15
                        color: Theme.textSecondary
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
                        color: Theme.textSecondary
                    }

                    MouseArea {
                        id: mouseClose
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.close()
                    }
                }
            }

            // ================= 2. Ô NHẬP MÃ SỐ NHÂN VIÊN =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 8

                Text {
                    text: "Mã số nhân viên"
                    font.family: Theme.fontFamily
                    font.pixelSize: 16
                    font.bold: true
                    color: Theme.textPrimary
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 64
                    radius: 14
                    color: "#F5F6F8"
                    border.color: root.activeField === "empId" ? Theme.brandPurple : "transparent"
                    border.width: 2

                    Text {
                        anchors.left: parent.left
                        anchors.leftMargin: 20
                        anchors.verticalCenter: parent.verticalCenter
                        text: root.employeeCodeText().length > 0 ? root.employeeCodeText() : "Nhấp để nhập mã số nhân viên"
                        font.family: Theme.fontFamily
                        font.pixelSize: 18
                        font.bold: root.employeeCodeText().length > 0
                        color: root.employeeCodeText().length > 0 ? Theme.textPrimary : "#9CA3AF"
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: {
                            root.activeField = "empId"
                            root.resetInactivityTimer()
                        }
                    }
                }
            }

            // ================= 3. Ô NHẬP MÃ PIN CÁ NHÂN =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 8

                Text {
                    text: "Mã PIN cá nhân"
                    font.family: Theme.fontFamily
                    font.pixelSize: 16
                    font.bold: true
                    color: Theme.textPrimary
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 64
                    radius: 14
                    color: "#F5F6F8"
                    border.color: root.activeField === "pin" ? Theme.brandPurple : "transparent"
                    border.width: 2

                    Text {
                        anchors.left: parent.left
                        anchors.leftMargin: 20
                        anchors.verticalCenter: parent.verticalCenter
                        property int pinLen: (typeof pinController !== "undefined" && pinController) ? pinController.currentPin.length : 0
                        text: pinLen > 0 ? "● ".repeat(pinLen).trim() : "Nhấp để nhập 6 chữ số PIN"
                        font.family: Theme.fontFamily
                        font.pixelSize: pinLen > 0 ? 24 : 18
                        font.bold: pinLen > 0
                        color: pinLen > 0 ? Theme.textPrimary : "#9CA3AF"
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: {
                            root.activeField = "pin"
                            root.resetInactivityTimer()
                        }
                    }
                }

                Text {
                    objectName: "pinStatusMessage"
                    Layout.fillWidth: true
                    wrapMode: Text.WordWrap
                    property string rawMsg: (typeof pinController !== "undefined" && pinController && pinController.statusMessage) ? pinController.statusMessage : ""
                    property string errCode: (typeof pinController !== "undefined" && pinController && typeof pinController.errorCode !== "undefined") ? pinController.errorCode : ""
                    property string msg: {
                        if (root.kioskUnauthorized) {
                            return "KIOSK_UNAUTHORIZED: Trạm Kiosk chưa được cấp phép hoặc đã bị vô hiệu hóa."
                        }
                        if (root.isOffline && root.offlineCacheExpired) {
                            return "OFFLINE_CACHE_EXPIRED: Bộ đệm ngoại tuyến đã quá hạn TTL. Vui lòng kết nối lại máy chủ."
                        }
                        if (root.isOffline && !root.hasOfflinePinVault) {
                            return "Trạm đang ngoại tuyến và chưa có kho xác thực PIN ngoại tuyến (pin_verifiers)."
                        }
                        if (rawMsg !== "") {
                            return rawMsg
                        }
                        return "Mã PIN được bảo mật an toàn để chống truy cập trái phép."
                    }
                    property bool isWarning: root.pinBlocked || errCode !== "" || ((typeof pinController !== "undefined" && pinController) ? (pinController.isLocked || msg.indexOf("Sai") !== -1 || msg.indexOf("khóa") !== -1 || msg.indexOf("phải") !== -1 || msg.indexOf("Không thể") !== -1 || msg.indexOf("lỗi") !== -1 || msg.indexOf("ngoại tuyến") !== -1) : false)
                    text: msg
                    font.family: Theme.fontFamily
                    font.pixelSize: 14
                    font.bold: isWarning
                    color: isWarning ? "#EF4444" : Theme.textSecondary
                }
            }

            // ================= 4. BÀN PHÍM SỐ VIRTUAL KEYPAD =================
            VirtualKeypad {
                Layout.fillWidth: true
                Layout.topMargin: 4
                enabled: !root.pinBlocked && ((typeof pinController !== "undefined" && pinController) ? !pinController.isLocked : true)
                opacity: enabled ? 1.0 : 0.4
                onDigitClicked: (digit) => {
                    root.resetInactivityTimer()
                    if (root.activeField === "empId") {
                        root.setEmployeeCodeText(root.employeeCodeText() + digit)
                    } else if (typeof pinController !== "undefined" && pinController) {
                        pinController.appendDigit(digit)
                    }
                }
                onBackspaceClicked: {
                    root.resetInactivityTimer()
                    if (root.activeField === "empId") {
                        root.setEmployeeCodeText(root.employeeCodeText().slice(0, -1))
                    } else if (typeof pinController !== "undefined" && pinController) {
                        pinController.backspace()
                    }
                }
                onClearClicked: {
                    root.resetInactivityTimer()
                    if (root.activeField === "empId") {
                        root.setEmployeeCodeText("")
                    } else if (typeof pinController !== "undefined" && pinController) {
                        pinController.clear()
                    }
                }
            }

            // ================= 5. NÚT XÁC NHẬN ĐIỂM DANH =================
            Rectangle {
                objectName: "pinConfirmButton"
                Layout.fillWidth: true
                Layout.preferredHeight: 64
                radius: 14

                property bool isReady: !root.pinBlocked && ((typeof pinController !== "undefined" && pinController) ? (!pinController.isLocked && !pinController.isVerifying && pinController.employeeCode.trim().length > 0 && pinController.currentPin.length >= 6) : false)
                color: isReady ? (mouseConfirm.pressed ? Qt.darker(Theme.brandPurple, 1.15) : Theme.brandPurple) : "#E0E7FF"

                Text {
                    anchors.centerIn: parent
                    text: (root.isOffline && root.offlinePinAllowed) ? "Xác nhận PIN ngoại tuyến" : "Xác nhận điểm danh"
                    font.family: Theme.fontFamily
                    font.pixelSize: 20
                    font.bold: true
                    color: parent.isReady ? "#FFFFFF" : "#6366F1"
                }

                MouseArea {
                    id: mouseConfirm
                    anchors.fill: parent
                    enabled: parent.isReady
                    cursorShape: parent.isReady ? Qt.PointingHandCursor : Qt.ArrowCursor
                    onClicked: {
                        root.resetInactivityTimer()
                        if (typeof pinController !== "undefined" && pinController) {
                            pinController.submitPin()
                        }
                    }
                }
            }

            Item { Layout.fillHeight: true }

            // ================= 6. FOOTER: HỦY =================
            Item {
                Layout.alignment: Qt.AlignHCenter
                Layout.preferredWidth: 200
                Layout.preferredHeight: 48

                Text {
                    anchors.centerIn: parent
                    text: "Hủy • Esc"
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
