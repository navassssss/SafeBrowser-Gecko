/* Yield between bounded chunks of DOM work, including when a page fights a guard. */
const DomWork = {
    create(visit, walk, schedule, limit = 200) {
        const pending = new Map();
        let active = null;
        let scheduled = false;
        function enqueue(node, deep = false) {
            if (!node) return;
            for (let parent = node.parentNode; parent; parent = parent.parentNode) {
                if (pending.get(parent) === true) return;
            }
            pending.set(node, deep || pending.get(node) === true);
            requestRun();
        }
        function requestRun() {
            if (scheduled) return;
            scheduled = true;
            schedule(run);
        }
        function run() {
            scheduled = false;
            let budget = limit;
            while (budget-- > 0) {
                if (!active) {
                    const first = pending.entries().next();
                    if (first.done) break;
                    const [root, deep] = first.value;
                    pending.delete(root);
                    active = deep ? walk(root) : [root][Symbol.iterator]();
                }
                const next = active.next();
                if (next.done) active = null;
                else visit(next.value);
            }
            if (active || pending.size) requestRun();
        }
        return { enqueue };
    }
};
if (typeof module !== 'undefined') module.exports = DomWork;
