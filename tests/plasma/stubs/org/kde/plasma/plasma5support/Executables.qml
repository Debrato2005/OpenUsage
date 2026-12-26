pragma Singleton
import QtQuick
import virtual

/**
 * The "executable" engine of Plasma. A test sets `answer`, which gets a command and returns { code, stdout }.
 * As in Plasma, one command text is one source: a second connection to a source that has an answer gets that
 * saved answer at once and starts no program. A source ends 10 ms after its last connection.
 */
QtObject {
    property var answer: null
    property var runs: []
    property var sources: ({})
    readonly property int took: 40

    function start(run) { answer = run; runs = []; sources = {}; }
    function connect(command, reader) {
        const known = sources[command];
        const source = known ?? (sources[command] = { readers: [], data: null, busy: false });
        source.readers.push(reader);
        if (known && known.data) reader.newData(command, known.data);
        else run(command);
    }
    function disconnect(command, reader) {
        const source = sources[command];
        if (!source) return;
        source.readers = source.readers.filter(r => r !== reader);
        Clock.set(10, () => { if (sources[command] === source && !source.readers.length) delete sources[command]; });
    }
    function run(command) {
        const source = sources[command];
        if (!source || source.busy) return;
        source.busy = true;
        runs.push({ command, at: Clock.now() });
        // The program sees the state of the moment it runs.
        const { code, stdout } = answer(command);
        Clock.set(took, () => {
            source.busy = false;
            source.data = { "exit code": code, "exit status": 0, "stdout": stdout, "stderr": "" };
            if (sources[command] === source) for (const reader of [...source.readers]) reader.newData(command, source.data);
        });
    }
}
