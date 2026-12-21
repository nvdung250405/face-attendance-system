// Implements: FR-01, FR-04, FR-20, UI-19, ADR-0002
// qmllint disable unqualified
// qmllint disable unresolved-type
// qmllint disable missing-property
import QtQuick
import QtQuick.Layouts
import "../theme"

Rectangle {
    id: root

    property string organizationName: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.organizationName) ? kioskViewModel.organizationName : "FAS Kiosk"
    property string stationTitle: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.stationTitle) ? kioskViewModel.stationTitle : "Trạm điểm danh"
    property string stationSubtitle: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.stationLabel) ? kioskViewModel.stationLabel : "KIOSK"
    property bool isOnline: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.isOnline : true
    property int offlineCount: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.pendingSyncCount : 0
    property int dlqCount: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.dlqCount : 0
    property bool isUnauthorized: (typeof kioskViewModel !== "undefined" && kioskViewModel) ? kioskViewModel.kioskUnauthorized : false
    property bool syncingGallery: (typeof kioskViewModel !== "undefined" && kioskViewModel && typeof kioskViewModel.syncingGallery !== "undefined") ? kioskViewModel.syncingGallery : false

    signal maintenanceExitRequested()

    implicitWidth: Theme.canvasWidth - (Theme.canvasPadding * 2) // 968px
    implicitHeight: Theme.headerHeight                           // 120px
    radius: Theme.radiusLg                                       // 18px
    color: Theme.bgCard                                          // #FFFFFF

    Rectangle {
        anchors.fill: parent
        anchors.topMargin: 4
        radius: root.radius
        color: Qt.rgba(0.067, 0.094, 0.153, 0.06)
        z: -1
    }

    Timer {
        id: clockTimer
        interval: 1000
        running: true
        repeat: true
        triggeredOnStart: true
        onTriggered: {
            var date = new Date()
            clockText.text = Qt.formatTime(date, "hh:mm:ss")
            dateText.text = Qt.formatDate(date, "dddd, dd/MM/yyyy")
        }
    }

    RowLayout {
        anchors.fill: parent
        anchors.leftMargin: 24
        anchors.rightMargin: 24
        spacing: 10

        // 1. Nhận diện tổ chức động
        RowLayout {
            Layout.alignment: Qt.AlignVCenter
            spacing: 14

            Rectangle {
                id: logoTile
                objectName: "maintenanceLogoTrigger"
                Layout.preferredWidth: 56
                Layout.preferredHeight: 56
                radius: 14
                color: Theme.brandPurple

                property int maintenanceTapCount: 0

                Timer {
                    id: maintenanceTapResetTimer
                    interval: 3000
                    repeat: false
                    onTriggered: logoTile.maintenanceTapCount = 0
                }

                Text {
                    anchors.centerIn: parent
                    text: "AI"
                    font.family: Theme.fontFamily
                    font.pixelSize: 26
                    font.bold: true
                    color: "#FFFFFF"
                }

                MouseArea {
                    id: logoTapArea
                    objectName: "maintenanceLogoMouseArea"
                    anchors.fill: parent
                    onClicked: {
                        logoTile.maintenanceTapCount += 1
                        if (logoTile.maintenanceTapCount >= 5) {
                            logoTile.maintenanceTapCount = 0
                            maintenanceTapResetTimer.stop()
                            root.maintenanceExitRequested()
                        } else {
                            maintenanceTapResetTimer.restart()
                        }
                    }
                }
            }

            ColumnLayout {
                spacing: 2
                RowLayout {
                    spacing: 8
                    Text {
                        text: root.organizationName
                        font.family: Theme.fontFamily
                        font.pixelSize: 22
                        font.bold: true
                        color: Theme.textPrimary
                    }
                    Rectangle {
                        visible: (typeof kioskViewModel !== "undefined" && kioskViewModel && kioskViewModel.isDevMode)
                        Layout.preferredHeight: 18
                        Layout.preferredWidth: 36
                        radius: 5
                        color: "#FEF3C7"
                        border.color: "#F59E0B"
                        border.width: 1
                        Text {
                            anchors.centerIn: parent
                            text: "DEV"
                            font.pixelSize: 9
                            font.bold: true
                            color: "#B45309"
                        }
                    }
                }
                Text {
                    text: "TRẠM ĐIỂM DANH"
                    font.family: Theme.fontFamily
                    font.pixelSize: 12
                    font.weight: Font.DemiBold
                    color: Theme.textSecondary
                }
            }
        }

        Item {
            Layout.fillWidth: true
        }

        // 2. Thông tin trạm / cơ sở động
        ColumnLayout {
            Layout.alignment: Qt.AlignVCenter
            spacing: 2

            Text {
                objectName: "headerStationTitle"
                text: root.stationTitle
                font.family: Theme.fontFamily
                font.pixelSize: 20
                font.bold: true
                color: Theme.textPrimary
            }

            Text {
                objectName: "headerStationSubtitle"
                text: root.stationSubtitle
                font.family: Theme.fontFamily
                font.pixelSize: 14
                color: Theme.textSecondary
            }
        }

        Item {
            Layout.fillWidth: true
        }

        // 3. Đồng hồ số và Lịch ngày
        ColumnLayout {
            Layout.alignment: Qt.AlignVCenter
            spacing: 4

            Text {
                id: clockText
                text: "00:00:00"
                font.family: Theme.fontFamily
                font.pixelSize: Theme.fontClockHeader
                font.bold: true
                color: Theme.textPrimary
            }

            Text {
                id: dateText
                text: ""
                font.family: Theme.fontFamily
                font.pixelSize: 15
                color: Theme.textSecondary
            }
        }

        Item {
            Layout.fillWidth: true
        }

        // 4a. Huy hiệu đang đồng bộ tập mẫu khuôn mặt (syncing_gallery)
        Rectangle {
            objectName: "syncingGalleryBadge"
            visible: root.syncingGallery
            Layout.alignment: Qt.AlignVCenter
            Layout.preferredWidth: Math.max(140, syncGalleryContent.implicitWidth + 24)
            Layout.preferredHeight: 44
            radius: 22
            color: "#EEF2FF"
            border.color: Theme.brandPurple
            border.width: 1

            RowLayout {
                id: syncGalleryContent
                anchors.centerIn: parent
                spacing: 6

                Text {
                    text: "↻"
                    font.pixelSize: 15
                    font.bold: true
                    color: Theme.brandPurple
                }

                Text {
                    objectName: "syncingGalleryBadgeText"
                    text: "Đang đồng bộ mẫu"
                    font.family: Theme.fontFamily
                    font.pixelSize: 14
                    font.bold: true
                    color: Theme.brandPurple
                }
            }
        }

        // 4b. Huy hiệu cảnh báo hàng đợi lỗi FAILED_DLQ (hiển thị cả khi online hoặc offline)
        Rectangle {
            objectName: "dlqBadge"
            visible: root.dlqCount > 0
            Layout.alignment: Qt.AlignVCenter
            Layout.preferredWidth: Math.max(132, dlqContent.implicitWidth + 24)
            Layout.preferredHeight: 44
            radius: 22
            color: Theme.statusErrorBg
            border.color: Theme.statusError
            border.width: 1

            RowLayout {
                id: dlqContent
                anchors.centerIn: parent
                spacing: 6

                Rectangle {
                    Layout.preferredWidth: 8
                    Layout.preferredHeight: 8
                    radius: 4
                    color: Theme.statusError
                }

                Text {
                    objectName: "dlqBadgeText"
                    text: "Lỗi đồng bộ: " + root.dlqCount
                    font.family: Theme.fontFamily
                    font.pixelSize: 14
                    font.bold: true
                    color: Theme.statusError
                }
            }
        }

        // 4b. Huy hiệu hàng đợi chờ đồng bộ (hiển thị ngay cả khi isOnline == true nếu backlog > 0)
        Rectangle {
            objectName: "pendingSyncBadge"
            visible: root.offlineCount > 0
            Layout.alignment: Qt.AlignVCenter
            Layout.preferredWidth: Math.max(140, pendingContent.implicitWidth + 24)
            Layout.preferredHeight: 44
            radius: 22
            color: Theme.statusWarningBg
            border.color: Theme.statusWarning
            border.width: 1

            RowLayout {
                id: pendingContent
                anchors.centerIn: parent
                spacing: 6

                Rectangle {
                    Layout.preferredWidth: 8
                    Layout.preferredHeight: 8
                    radius: 4
                    color: Theme.statusWarning
                }

                Text {
                    objectName: "pendingSyncBadgeText"
                    text: root.isOnline ? ("Đang đồng bộ: " + root.offlineCount) : ("Chờ đồng bộ: " + root.offlineCount)
                    font.family: Theme.fontFamily
                    font.pixelSize: 14
                    font.bold: true
                    color: Theme.statusWarning
                }
            }
        }

        // 4c. Huy hiệu mạng (Network badge)
        Rectangle {
            objectName: "networkBadge"
            Layout.alignment: Qt.AlignVCenter
            Layout.preferredWidth: Math.max(128, networkContent.implicitWidth + 24)
            Layout.preferredHeight: 44
            radius: 22
            color: root.isUnauthorized ? Theme.statusErrorBg : (root.isOnline ? "#E8F7ED" : Theme.statusErrorBg)

            RowLayout {
                id: networkContent
                anchors.centerIn: parent
                spacing: 8

                Rectangle {
                    Layout.preferredWidth: 8
                    Layout.preferredHeight: 8
                    radius: 4
                    color: root.isUnauthorized ? Theme.statusError : (root.isOnline ? "#20A464" : Theme.statusError)
                }

                Text {
                    objectName: "networkBadgeText"
                    text: root.isUnauthorized ? "Không hợp lệ" : (root.isOnline ? "Trực tuyến" : "Ngoại tuyến")
                    font.family: Theme.fontFamily
                    font.pixelSize: 15
                    font.bold: true
                    color: root.isUnauthorized ? Theme.statusError : (root.isOnline ? "#159447" : Theme.statusError)
                }
            }
        }
    }
}
