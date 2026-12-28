// All positions are screen DIPs. Keep the opposite edge fixed, including
// when the pointer passes a size limit or a monitor has a negative origin.
const gripHeight = 40;
function fitBounds(b, area, minimum, partial = false) {
  const width = Math.min(area.width, Math.max(minimum.minWidth, b.width));
  const height = Math.min(area.height, Math.max(minimum.minHeight, b.height));
  const visible = partial ? Math.min(height, gripHeight) : height;
  return { x: Math.max(area.x, Math.min(b.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(b.y, area.y + area.height - visible)), width, height };
}

function resizeBounds(start, edge, dx, dy, area, minimum) {
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
  let { x, y } = start;
  let right = x + start.width, bottom = y + start.height;
  if (edge.includes('w')) x = clamp(x + dx, area.x, right - minimum.minWidth);
  if (edge.includes('e')) right = clamp(right + dx, x + minimum.minWidth, area.x + area.width);
  const floor = area.y + area.height;
  if (edge.includes('n')) y = clamp(y + dy, Math.max(area.y, bottom - area.height),
    Math.min(bottom - minimum.minHeight, floor - gripHeight));
  if (edge.includes('s')) bottom = clamp(bottom + dy, y + minimum.minHeight, Math.max(floor, bottom));
  return { x, y, width: right - x, height: bottom - y };
}

module.exports = { resizeBounds, fitBounds };
