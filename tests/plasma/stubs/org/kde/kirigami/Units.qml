pragma Singleton
import QtQuick

QtObject {
    readonly property int gridUnit: 18
    readonly property int smallSpacing: 4
    readonly property int largeSpacing: 8
    /** Plasma gives 0 or 1 for reduced motion. */
    property int longDuration: 200
    property int shortDuration: 100
}
