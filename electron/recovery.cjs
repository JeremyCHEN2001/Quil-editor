const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
class RecoveryJournal {
  constructor(directory) {
    this.directory = directory;
    this.sequence = 0;
    this.queue = Promise.resolve();
  }
  async read() {
    const records = [];
    const failedSlots = [];
    for (const slot of [0, 1]) {
      try {
        const r = JSON.parse(
          await fs.readFile(
            path.join(this.directory, `draft-${slot}.json`),
            "utf8",
          ),
        );
        if (
          Number.isSafeInteger(r.sequence) &&
          r.checksum === hash(r.payload) &&
          typeof r.payload.text === "string" &&
          typeof r.payload.name === "string"
        )
          records.push(r);
        else failedSlots.push(slot);
      } catch (error) {
        if (error.code !== "ENOENT") failedSlots.push(slot);
      }
    }
    records.sort((a, b) => b.sequence - a.sequence);
    this.sequence = records[0]?.sequence || 0;
    this.degraded = failedSlots.length > 0;
    if (this.degraded && !records.length)
      throw Error("草稿恢复文件损坏或暂时无法读取");
    return records[0]?.payload || null;
  }
  async recover(decide) {
    for (;;) {
      let record = null;
      try {
        record = await this.read();
        if (!this.degraded) return record;
      } catch (error) {
        if (!this.degraded) throw error;
      }
      const backup = this.directory + "-preserved-" + randomUUID();
      if ((await decide(record, backup)) === "retry") continue;
      await fs.rename(this.directory, backup);
      this.sequence = 0;
      if (record) {
        try {
          await this.write(record);
        } catch (error) {
          // Leave the preserved directory intact, even when storage is full.
          throw Error("无法创建新的恢复日志，原日志已保存在 " + backup, {
            cause: error,
          });
        }
      }
      return record;
    }
  }
  write(payload) {
    const operation = this.queue
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(this.directory, { recursive: true });
        const sequence = ++this.sequence;
        const target = path.join(this.directory, `draft-${sequence % 2}.json`),
          temp = target + ".tmp";
        const file = await fs.open(temp, "w", 0o600);
        try {
          await file.writeFile(
            JSON.stringify({ sequence, payload, checksum: hash(payload) }),
          );
          await file.sync();
        } finally {
          await file.close();
        }
        await fs.rename(temp, target);
        try {
          const dir = await fs.open(this.directory, "r");
          try {
            await dir.sync();
          } finally {
            await dir.close();
          }
        } catch {
          /* Directory fsync is unavailable on some Windows filesystems. */
        }
      });
    this.queue = operation;
    return operation;
  }
  clear() {
    const operation = this.queue
      .catch(() => {})
      .then(async () => {
        for (const slot of [0, 1])
          await fs.rm(path.join(this.directory, `draft-${slot}.json`), {
            force: true,
          });
        this.sequence = 0;
      });
    this.queue = operation;
    return operation;
  }
}
module.exports = { RecoveryJournal };
