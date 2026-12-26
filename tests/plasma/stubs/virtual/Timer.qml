import QtQuick
import virtual

/** QtQuick's Timer on the virtual clock. */
QtObject {
    id: timer
    property int interval: 1000
    property bool repeat: false
    property bool running: false
    property bool triggeredOnStart: false
    property int alarm: 0
    property bool ready: false
    signal triggered

    function start() { running = true; }
    function stop() { running = false; }
    function restart() { running = false; running = true; }
    function wind() {
        Clock.clear(alarm);
        if (ready && running) alarm = Clock.set(Math.max(1, interval), fire);
    }
    function fire() {
        if (repeat) wind();
        else running = false;
        triggered();
    }
    onRunningChanged: {
        wind();
        if (ready && running && triggeredOnStart) triggered();
    }
    onIntervalChanged: wind()
    Component.onCompleted: {
        ready = true;
        wind();
        if (running && triggeredOnStart) triggered();
    }
    Component.onDestruction: Clock.clear(alarm)
}
