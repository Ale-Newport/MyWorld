/** Fit the actual CMS groups in the space between the heading and scrubber.
 * A single extra column can save several rows, so calculate each candidate
 * before committing any CSS. No layout reads per tile or per scroll frame. */
export function toolboxFit(width: number, height: number, groups: number[], caption = 0) {
  const compact = width < 525 || height < 460
  const gap = compact ? 4 : 6
  const rail = compact ? 64 : 88
  const total = groups.reduce((sum, count) => sum + count, 0)
  const fit = (counts: number[], space: number, budget: number) => {
    let tile = 0, columns = 1
    for (let n = 1; n <= Math.max(...counts); n++) {
      const rows = counts.reduce((sum, count) => sum + Math.ceil(count / n), 0)
      const side = Math.floor(Math.min(
        (space + gap) / n - gap,
        (budget + gap) / rows - gap - caption,
        104,
      ))
      if (side > tile) { tile = side; columns = n }
    }
    return { tile: Math.max(1, tile), columns }
  }
  // The top padding of each family includes its one-pixel rule.
  const grouped = fit(groups, width - rail - gap, height - groups.length * gap)
  const packed = grouped.tile < 34
  return { compact, packed, gap, rail, ...(packed ? fit([total], width, height) : grouped) }
}
