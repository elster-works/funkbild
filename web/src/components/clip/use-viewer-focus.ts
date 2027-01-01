import { createEffect, createMemo, type Accessor } from "solid-js"

/**
 * Focus inside the clip viewer. Returns what takes focus as the viewer
 * opens: the clip's player, so its shortcuts work at once, or the media's own
 * box for a screenshot or a clip that has nothing to play yet.
 *
 * If stepping to another clip removes the focused element, restore focus
 * to the player. Leave other controls (an arrow, a menu) focused.
 */
export function useViewerFocus(
  clipId: Accessor<string>,
  media: () => HTMLElement | undefined,
): () => HTMLElement | null {
  const target = () => {
    const box = media()
    return (
      box?.querySelector<HTMLElement>("[data-slot='video-player']") ??
      box ??
      null
    )
  }
  // The memo keeps it to another clip: an effect also runs when the same
  // clip's row was only refreshed.
  createEffect(createMemo(clipId), () => {
    const focused = document.activeElement
    const box = media()
    // The dialog may still hold focus on a phone, or the media box may
    // have it after a screenshot. In both cases focus the new player.
    if (focused && focused !== document.body && !(box && focused.contains(box)))
      return
    target()?.focus({ preventScroll: true })
  })
  return target
}
