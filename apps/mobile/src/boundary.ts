/** 地块边界解析：Leaflet 序 [纬度, 经度]，原始几何为 [经度, 纬度]。
 *  与桌面端 utils/geo.ts 同口径，只保留移动端打点需要的主环与中心。 */
export interface PlotBoundary {
  name: string
  parcelCode: string
  rings: [number, number][][]
  center: [number, number]
}

type Ring = number[][]

function asRing(value: unknown): Ring | null {
  if (!Array.isArray(value)) return null
  return value.filter((point): point is number[] => Array.isArray(point) && point.length >= 2 && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])))
}

function candidateRings(source: unknown): Ring[] {
  if (!source) return []
  if (typeof source === 'string') {
    try {
      return candidateRings(JSON.parse(source))
    } catch {
      return []
    }
  }
  if (Array.isArray(source)) {
    const first = source[0]
    if (first && Array.isArray(first) && typeof first[0] === 'number' && typeof first[1] === 'number') {
      return [source as Ring]
    }
    return source.flatMap((item) => candidateRings(item))
  }
  if (typeof source === 'object') {
    const record = source as { coordinates?: unknown; rings?: unknown; outer?: unknown }
    return [...candidateRings(record.coordinates), ...candidateRings(record.rings), ...candidateRings(record.outer)]
  }
  return []
}

function dedupe(points: [number, number][]): [number, number][] {
  const result: [number, number][] = []
  for (const point of points) {
    const last = result[result.length - 1]
    if (!last || last[0] !== point[0] || last[1] !== point[1]) result.push(point)
  }
  const first = result[0]
  const lastPoint = result[result.length - 1]
  if (result.length > 1 && first && lastPoint && first[0] === lastPoint[0] && first[1] === lastPoint[1]) result.pop()
  return result
}

function ringArea(ring: [number, number][]): number {
  let total = 0
  for (let i = 0; i < ring.length; i += 1) {
    const [lat1, lng1] = ring[i]!
    const [lat2, lng2] = ring[(i + 1) % ring.length]!
    total += lng1 * lat2 - lng2 * lat1
  }
  return Math.abs(total / 2)
}

/** 主环 = 最大环：防止多环顺序异常把视野拉到内环上 */
function primaryRing(rings: [number, number][][]): [number, number][] | null {
  let best: [number, number][] | null = null
  let bestArea = 0
  for (const ring of rings) {
    const size = ringArea(ring)
    if (size > bestArea) {
      bestArea = size
      best = ring
    }
  }
  return best
}

function ringCenter(ring: [number, number][]): [number, number] {
  let lat = 0
  let lng = 0
  for (const point of ring) {
    lat += point[0]
    lng += point[1]
  }
  const count = ring.length || 1
  return [lat / count, lng / count]
}

/** 兼容 GeoJSON Polygon/MultiPolygon 与历史数组格式；主环放首位 */
export function parsePlotBoundary(plot: { geom?: unknown; boundary?: unknown; coordinates?: unknown; name?: string; parcelName?: string; parcelCode?: string; parcelId?: string; id?: string }): PlotBoundary | null {
  const rings = candidateRings(plot.geom ?? plot.boundary ?? plot.coordinates)
    .map(asRing)
    .filter((ring): ring is Ring => !!ring && ring.length >= 3)
    .map((ring) => dedupe(ring.map((point) => [Number(point[1]), Number(point[0])] as [number, number])))
    .filter((ring) => ring.length >= 3)
  const ring = primaryRing(rings)
  if (!ring) return null
  const parcelCode = String(plot.parcelCode ?? plot.parcelId ?? plot.id ?? '')
  return {
    name: String(plot.name ?? plot.parcelName ?? parcelCode),
    parcelCode,
    rings: [ring, ...rings.filter((item) => item !== ring)],
    center: ringCenter(ring),
  }
}

export function parsePlotBoundaries(plots: Array<Parameters<typeof parsePlotBoundary>[0]>): PlotBoundary[] {
  return plots.map(parsePlotBoundary).filter((item): item is PlotBoundary => !!item)
}