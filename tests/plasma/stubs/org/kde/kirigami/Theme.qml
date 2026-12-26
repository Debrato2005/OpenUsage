pragma Singleton
import QtQuick

QtObject {
    readonly property color backgroundColor: "#000000"
    readonly property color textColor: "#ffffff"
    readonly property color highlightColor: "#0000ff"
    readonly property color neutralTextColor: "#ffaa00"
    readonly property color negativeTextColor: "#ff0000"
    readonly property color positiveTextColor: "#00ff00"
    readonly property color disabledTextColor: "#888888"
    readonly property font defaultFont: Qt.application.font
    readonly property font smallFont: Qt.application.font
}
