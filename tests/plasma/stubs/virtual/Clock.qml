pragma Singleton
import QtQuick

/** The only time in these tests. It moves when a test moves it, and fires what comes due in order. */
QtObject {
    id: clock
    property double time: 0
    property var alarms: []
    property int next: 0

    function now() { return time; }
    function start(at) { time = at; alarms = []; }
    function set(after, run) {
        const id = ++next;
        alarms = [...alarms, { id, at: time + after, run }];
        return id;
    }
    function clear(id) { alarms = alarms.filter(a => a.id !== id); }
    function advance(ms) {
        const end = time + ms;
        for (let count = 0; ; count++) {
            if (count > 100000) throw new Error("The virtual clock does not settle");
            const due = alarms.filter(a => a.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
            if (!due) break;
            clear(due.id);
            time = Math.max(time, due.at);
            due.run();
        }
        time = end;
    }
}
