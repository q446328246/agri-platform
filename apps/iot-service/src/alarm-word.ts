/**
 * 报警字按位异或。
 *
 * 设备把开关量/报警状态打包成一个「报警字」（bitmask），平台缓存上一次的值，
 * 与本次按位异或得到「变化位」：0→1 视为该位告警开启，1→0 视为该位告警关闭。
 * 这样只需上报变化位，不必每次把所有位都当新告警重发，也不会漏掉短暂抖动。
 */

/** 单个变化位：bit 索引（0 起）与该位当前是否有效 */
export interface AlarmBitChange {
  bit: number;
  /** true=0→1（告警开启），false=1→0（告警关闭） */
  active: boolean;
}

const UINT32_MASK = 0xffffffff;

/**
 * 计算报警字变化位。入参会按 32 位无符号归一，`previous` 缺省视为 0（首帧全部「开启」）。
 * 返回值只含发生变化的位，按位编号升序。
 */
export function diffAlarmWord(previous: number | null | undefined, current: number, bits = 32): AlarmBitChange[] {
  const limit = Math.max(1, Math.min(32, Math.floor(bits)));
  const prev = (previous ?? 0) >>> 0;
  const curr = current >>> 0;
  let changed = (prev ^ curr) & UINT32_MASK;
  const changes: AlarmBitChange[] = [];
  for (let bit = 0; bit < limit && changed !== 0; bit += 1) {
    if ((changed & 1) !== 0) changes.push({ bit, active: (curr & (1 << bit)) !== 0 });
    changed >>>= 1;
  }
  return changes;
}
