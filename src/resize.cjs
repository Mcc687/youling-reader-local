// All positions are screen DIPs. Keep the opposite edge fixed, including
// when the pointer passes a size limit or a monitor has a negative origin.
function resizeBounds(start, edge, dx, dy, area, minimum) {
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
  let { x, y } = start;
  let right = x + start.width, bottom = y + start.height;
  if (edge.includes('w')) x = clamp(x + dx, area.x, right - minimum.minWidth);
  if (edge.includes('e')) right = clamp(right + dx, x + minimum.minWidth, area.x + area.width);
  if (edge.includes('n')) y = clamp(y + dy, area.y, bottom - minimum.minHeight);
  if (edge.includes('s')) bottom = clamp(bottom + dy, y + minimum.minHeight, area.y + area.height);
  return { x, y, width: right - x, height: bottom - y };
}

module.exports = { resizeBounds };
