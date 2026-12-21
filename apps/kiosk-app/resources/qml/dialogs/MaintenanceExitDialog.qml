// Implements: NFR-06, NFR-07 | Ref: ADR-0005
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
    z: 1100
    visible: root.isOpen || opacity > 0
    opacity: 0.0

    property bool isOpen: false
    readonly property bool isLockedOut: (typeof maintenanceController !== "undefined" && maintenanceController) ? maintenanceController.isLockedOut : false
    readonly property string statusText: (typeof maintenanceController !== "undefined" && maintenanceController) ? maintenanceController.statusMessage : ""
    readonly property bool requiresPin: (typeof isProdMode !== "undefined" && isProdMode)

    onIsOpenChanged: {
        if (isOpen) {
            pinInput.forceActiveFocus()
            inactivityTimer.restart()
        } else {
            inactivityTimer.stop()
        }
    }

    Timer {
        id: inactivityTimer
        objectName: "maintenanceInactivityTimer"
        interval: 30000
        repeat: false
        running: root.isOpen
        onTriggered: root.close()
    }

    Timer {
        id: lockoutTickTimer
        interval: 1000
        repeat: true
        running: root.isOpen && root.isLockedOut
        onTriggered: {
            if (typeof maintenanceController !== "undefined" && maintenanceController) {
                maintenanceController.refreshStatus()
            }
        }
    }

    function resetInactivityTimer() {
        if (root.isOpen) {
            inactivityTimer.restart()
        }
    }

    function open() {
        pinInput.text = ""
        isOpen = true
        opacity = 1.0
        if (typeof maintenanceController !== "undefined" && maintenanceController) {
            maintenanceController.refreshStatus()
        }
        inactivityTimer.restart()
        pinInput.forceActiveFocus()
    }

    function close() {
        inactivityTimer.stop()
        pinInput.text = ""
        isOpen = false
        opacity = 0.0
    }

    function submit() {
        root.resetInactivityTimer()
        if (root.isLockedOut) {
            return
        }
        if (typeof maintenanceController !== "undefined" && maintenanceController) {
            var ok = maintenanceController.verify_and_request_exit(pinInput.text)
            if (!ok) {
                pinInput.text = ""
                pinInput.forceActiveFocus()
            }
        }
    }

    Behavior on opacity {
        NumberAnimation { duration: 200; easing.type: Easing.OutCubic }
    }

    Connections {
        target: (typeof maintenanceController !== "undefined" && maintenanceController) ? maintenanceController : null

        function onExitAuthorized() {
            root.close()
        }
    }

    // 1. Backdrop Overlay
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, 0.72)

        MouseArea {
            anchors.fill: parent
            onClicked: root.close()
        }
    }

    // 2. Centered Modal Card
    Rectangle {
        id: cardItem
        width: 720
        height: 920
        anchors.centerIn: parent
        radius: 24
        color: Theme.bgCard
        border.color: "#E5E7EB"
        border.width: 1
        clip: true

        MouseArea {
            anchors.fill: parent
            onClicked: {
                pinInput.forceActiveFocus()
                root.resetInactivityTimer()
            }
        }

        ColumnLayout {
            anchors.fill: parent
            anchors.margins: 40
            spacing: 20

            // Header
            RowLayout {
                Layout.fillWidth: true

                ColumnLayout {
                    spacing: 6
                    Text {
                        text: "Thoát bảo trì trạm Kiosk"
                        font.family: Theme.fontFamily
                        font.pixelSize: 28
                        font.bold: true
                        color: Theme.textPrimary
                    }

                    Text {
                        text: root.requiresPin
                            ? "Nhập mã bảo trì của kỹ thuật viên để đóng ứng dụng an toàn."
                            : "Chế độ phát triển: nhấn Xác nhận thoát để đóng ứng dụng (hoặc nhập mã nếu đã cấu hình)."
                        font.family: Theme.fontFamily
                        font.pixelSize: 15
                        color: Theme.textSecondary
                        wrapMode: Text.WordWrap
                        Layout.fillWidth: true
                    }
                }
            }

            // Masked PIN/Password Input
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 8

                Text {
                    text: "Mã thoát bảo trì"
                    font.family: Theme.fontFamily
                    font.pixelSize: 16
                    font.bold: true
                    color: Theme.textPrimary
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 68
                    radius: 14
                    color: "#F5F6F8"
                    border.color: root.isLockedOut ? Theme.statusError : Theme.brandPurple
                    border.width: 2

                    TextInput {
                        id: pinInput
                        objectName: "maintenancePinInput"
                        anchors.fill: parent
                        anchors.leftMargin: 20
                        anchors.rightMargin: 20
                        verticalAlignment: TextInput.AlignVCenter
                        echoMode: TextInput.Password
                        passwordCharacter: "•"
                        font.family: Theme.fontFamily
                        font.pixelSize: 24
                        color: Theme.textPrimary
                        enabled: !root.isLockedOut
                        focus: true
                        onTextChanged: root.resetInactivityTimer()
                        Keys.onReturnPressed: root.submit()
                        Keys.onEnterPressed: root.submit()
                        Keys.onEscapePressed: root.close()
                    }

                    Text {
                        anchors.left: parent.left
                        anchors.leftMargin: 20
                        anchors.verticalCenter: parent.verticalCenter
                        visible: pinInput.text.length === 0
                        text: "Nhập mã bảo trì"
                        font.family: Theme.fontFamily
                        font.pixelSize: 17
                        color: "#9CA3AF"
                    }
                }

                Text {
                    objectName: "maintenanceStatusMessage"
                    Layout.fillWidth: true
                    wrapMode: Text.WordWrap
                    visible: root.statusText !== ""
                    text: root.statusText
                    font.family: Theme.fontFamily
                    font.pixelSize: 14
                    font.bold: true
                    color: Theme.statusError
                }
            }

            // Touch Virtual Keypad
            VirtualKeypad {
                Layout.fillWidth: true
                Layout.topMargin: 4
                enabled: !root.isLockedOut
                opacity: enabled ? 1.0 : 0.4
                onDigitClicked: (digit) => {
                    root.resetInactivityTimer()
                    pinInput.text += digit
                }
                onBackspaceClicked: {
                    root.resetInactivityTimer()
                    pinInput.text = pinInput.text.slice(0, -1)
                }
                onClearClicked: {
                    root.resetInactivityTimer()
                    pinInput.text = ""
                }
            }

            Item { Layout.fillHeight: true }

            // Action Buttons: [Hủy] left, [Xác nhận thoát] right
            RowLayout {
                Layout.fillWidth: true
                spacing: 16

                Rectangle {
                    objectName: "maintenanceCancelButton"
                    Layout.fillWidth: true
                    Layout.preferredHeight: 68
                    radius: 14
                    color: mouseCancel.pressed ? "#E5E7EB" : "#F3F4F6"
                    border.color: "#D1D5DB"
                    border.width: 1

                    Text {
                        anchors.centerIn: parent
                        text: "Hủy"
                        font.family: Theme.fontFamily
                        font.pixelSize: 19
                        font.bold: true
                        color: Theme.textPrimary
                    }

                    MouseArea {
                        id: mouseCancel
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.close()
                    }
                }

                Rectangle {
                    objectName: "maintenanceConfirmButton"
                    Layout.fillWidth: true
                    Layout.preferredHeight: 68
                    radius: 14
                    property bool isReady: !root.isLockedOut && (!root.requiresPin || pinInput.text.length > 0)
                    color: isReady ? (mouseConfirm.pressed ? "#B91C1C" : Theme.statusError) : "#FECACA"

                    Text {
                        anchors.centerIn: parent
                        text: "Xác nhận thoát"
                        font.family: Theme.fontFamily
                        font.pixelSize: 19
                        font.bold: true
                        color: parent.isReady ? "#FFFFFF" : "#991B1B"
                    }

                    MouseArea {
                        id: mouseConfirm
                        anchors.fill: parent
                        enabled: parent.isReady
                        cursorShape: parent.isReady ? Qt.PointingHandCursor : Qt.ArrowCursor
                        onClicked: root.submit()
                    }
                }
            }
        }
    }
}
