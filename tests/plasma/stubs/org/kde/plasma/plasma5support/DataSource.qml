import QtQuick
import org.kde.plasma.plasma5support
import virtual as Virtual

QtObject {
    id: reader
    property string engine: ""
    property int interval: 0
    property var connectedSources: []
    property var joined: []
    property bool ready: false
    default property list<QtObject> children
    signal newData(string sourceName, var data)

    readonly property Virtual.Timer poll: Virtual.Timer {
        interval: reader.interval
        repeat: true
        running: reader.interval > 0 && reader.joined.length > 0
        onTriggered: reader.joined.forEach(source => Executables.run(source))
    }
    function connectSource(source) { if (!connectedSources.includes(source)) connectedSources = [...connectedSources, source]; }
    function disconnectSource(source) { connectedSources = connectedSources.filter(s => s !== source); }
    function join() {
        if (!ready) return;
        if (engine !== "executable") throw new Error(`Unknown engine ${engine}`);
        const wanted = [...connectedSources], before = joined;
        joined = wanted;
        for (const source of before) if (!wanted.includes(source)) Executables.disconnect(source, reader);
        for (const source of wanted) if (!before.includes(source)) Executables.connect(source, reader);
    }
    onConnectedSourcesChanged: join()
    Component.onCompleted: { ready = true; join(); }
}
