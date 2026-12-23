/* Whether a phone is held sideways (the row then stands at the right of the picture). The soft keyboard makes the page low in portrait too, so the device's own word decides where it has one (PAGE-01: no DOM here). */
export function sideways({ width, height, orientation }) {
  return width > height && height < 500 && !String(orientation || '').startsWith('portrait');
}
