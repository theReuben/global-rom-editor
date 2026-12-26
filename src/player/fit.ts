/** Scales a game canvas to its container in whole steps, so pixels stay square. */
export function fitCanvas(canvas: HTMLCanvasElement, box: HTMLElement, view: { w: number; h: number }): () => void {
  const fit = () => {
    const dpr = window.devicePixelRatio || 1
    const k = Math.max(1, Math.floor(Math.min((box.clientWidth * dpr) / view.w, (box.clientHeight * dpr) / view.h)))
    if (canvas.width !== view.w * k) { canvas.width = view.w * k; canvas.height = view.h * k }
    canvas.style.width = `${(view.w * k) / dpr}px`
    canvas.style.height = `${(view.h * k) / dpr}px`
  }
  fit()
  const o = new ResizeObserver(fit)
  o.observe(box)
  return () => o.disconnect()
}
