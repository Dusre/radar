// Tracks which map tool (measure, forecast, ...) is active. Only one can be active
// at a time: activating one switches the previous one off, so the tools don't need
// to know about each other.

const deactivators = new Map(); // tool name -> function that switches the tool off
let activeTool = null;

export function registerTool(name, deactivate) {
    deactivators.set(name, deactivate);
}

export function activateTool(name) {
    const previous = activeTool;
    activeTool = name; // set first, so the previous tool's deactivate() can't clear it
    if (previous && previous !== name) {
        const deactivate = deactivators.get(previous);
        if (deactivate) deactivate();
    }
}

export function deactivateTool(name) {
    if (activeTool === name) activeTool = null;
}
