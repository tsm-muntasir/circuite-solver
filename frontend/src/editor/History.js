/** Linear undo/redo over serialized snapshots. */
export class History {
  constructor(limit = 200) {
    this.limit = limit;
    this.stack = [];
    this.index = -1;
  }

  reset(snapshot) {
    this.stack = [snapshot];
    this.index = 0;
  }

  /** Records a snapshot. Returns false when it equals the current one. */
  push(snapshot) {
    if (this.stack[this.index] === snapshot) return false;
    this.stack.length = this.index + 1;
    this.stack.push(snapshot);
    this.index += 1;
    if (this.stack.length > this.limit) { this.stack.shift(); this.index -= 1; }
    return true;
  }

  undo() { return this.canUndo() ? this.stack[--this.index] : null; }

  redo() { return this.canRedo() ? this.stack[++this.index] : null; }

  canUndo() { return this.index > 0; }

  canRedo() { return this.index < this.stack.length - 1; }
}
