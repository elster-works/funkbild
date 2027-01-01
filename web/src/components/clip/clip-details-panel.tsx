import { revalidate } from "@solidjs/router"
import type { JSX } from "@solidjs/web"
import {
  createDeferred,
  createEffect,
  createMemo,
  Errored,
  For,
  Show,
} from "solid-js"

import { isApiError } from "@/api/client"
import type { ClipPage } from "@/api/schema.gen"
import { ContentEmptyState } from "@/components/feedback/empty-state"
import { t } from "@/i18n"
import { clipHref } from "@/lib/app-paths"
import type { ClipRow } from "@/lib/clip-queries"
import { getMoreClips } from "@/lib/feed-queries"
import { currentSession } from "@/lib/session"
import { Button } from "@/ui/components/button"
import { Spinner } from "@/ui/components/spinner"

import { ClipCardTrigger } from "./clip-card-trigger"
import { clipListSnapshot, setActiveClipList } from "./clip-list-context"
import { ClipMeta } from "./clip-meta"

export function ClipDetailsPanel(props: {
  row: ClipRow
  /**
   * Whether "More clips" may load. The viewer holds it back until the
   * clip's first frame shows, so it doesn't compete with the video.
   */
  loadSecondary: boolean
  onRequestDelete: () => void
  deletePending: boolean
  onNavigate: (row: ClipRow) => void
  /** Viewer dialog close button, level with the title. */
  closeAction?: JSX.Element
  /**
   * The player or image. It fills the left column and sets the sheet's
   * height; the clip's panel runs beside it.
   */
  media: JSX.Element
}) {
  let panel: HTMLElement | undefined
  createEffect(
    createMemo(() => props.row.id),
    () => panel?.scrollTo(0, 0),
  )

  const viewerId = () => currentSession()?.user.id ?? null
  const isScreenshot = () => props.row.mediaKind === "image"
  const moreLabel = () =>
    isScreenshot() ? t("More screenshots") : t("More clips")

  const retryMoreClips = (reset: () => void) => {
    revalidate(
      getMoreClips.keyFor(
        props.row.id,
        props.row.gameId,
        props.row.mediaKind,
        viewerId(),
      ),
    )
    reset()
  }

  return (
    <div class="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_var(--clip-modal-sidebar)] lg:grid-rows-[minmax(0,1fr)]">
      <div class="min-w-0 self-center">{props.media}</div>
      {/* The clip's panel: its details, then "More clips", scrolling as one.
          Size containment keeps the panel from setting the sheet's height:
          the media decides it. */}
      <aside
        ref={(element) => (panel = element)}
        class="border-border flex min-h-0 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent] flex-col overflow-y-auto overscroll-contain border-l max-lg:border-t max-lg:border-l-0 lg:[contain:size]"
      >
        <div class="border-border border-b px-5 pt-4 pb-5">
          <ClipMeta
            row={props.row}
            closeAction={props.closeAction}
            onRequestDelete={props.onRequestDelete}
            deletePending={props.deletePending}
          />
        </div>
        <section aria-label={moreLabel()} class="flex flex-col">
          <h2 class="text-foreground px-5 pt-4 pb-3 text-[15px] leading-6 font-semibold">
            {moreLabel()}
          </h2>
          <div class="flex flex-col gap-4 px-5 pb-5">
            <Errored
              fallback={moreClipsErrorView(
                () => clipHref(props.row.gameRef?.slug ?? null, props.row.id),
                isScreenshot,
                retryMoreClips,
              )}
            >
              <Show when={`${props.row.mediaKind}:${viewerId() ?? ""}`} keyed>
                <MoreClips
                  load={props.loadSecondary}
                  row={props.row}
                  viewerId={viewerId()}
                  onOpen={props.onNavigate}
                />
              </Show>
            </Errored>
          </div>
        </section>
      </aside>
    </div>
  )
}

function moreClipsPending() {
  return (
    <div class="animate-delayed-appear">
      <Spinner class="size-5" />
    </div>
  )
}

/**
 * The "More clips" `<Errored>` fallback: signed-out viewers on a browse-gated
 * instance get a sign-in link back to the clip, other failures a retry.
 */
function moreClipsErrorView(
  clipPath: () => string,
  isScreenshot: () => boolean,
  retry: (reset: () => void) => void,
) {
  return (error: () => unknown, reset: () => void) => (
    <Show
      when={isUnauthorized(error())}
      fallback={
        <div class="text-foreground-muted text-sm" role="status">
          <p>
            {isScreenshot()
              ? t("Couldn't load more screenshots")
              : t("Couldn't load more clips")}
          </p>
          <Button variant="ghost" size="sm" onClick={() => retry(reset)}>
            {t("Retry")}
          </Button>
        </div>
      }
    >
      <a
        href={`/login?${new URLSearchParams({ redirect: clipPath() }).toString()}`}
        class="text-accent text-sm hover:underline"
      >
        {isScreenshot()
          ? t("Sign in to see more screenshots")
          : t("Sign in to see more clips")}
      </a>
    </Show>
  )
}

function isUnauthorized(error: unknown): boolean {
  return isApiError(error) && error.status === 401
}

function MoreClips(props: {
  load: boolean
  row: ClipRow
  viewerId: string | null
  onOpen: (row: ClipRow) => void
}) {
  // Keep the last cards through both the wait for the frame and the fetch.
  // A slow response must never hold up another step through the viewer.
  const moreClips = createDeferred<ClipPage | null>(
    (previous) => {
      if (!props.load) return previous
      const { id, gameId, mediaKind } = props.row
      return getMoreClips(id, gameId, mediaKind, props.viewerId)
    },
    { loadingValue: null },
  )
  const rows = () => moreClips()?.items ?? []
  const open = (row: ClipRow) => {
    setActiveClipList(clipListSnapshot(rows()))
    props.onOpen(row)
  }
  return (
    <Show when={moreClips()} fallback={moreClipsPending()}>
      <Show
        when={rows().length > 0}
        fallback={
          <ContentEmptyState
            seed={`more-clips-${props.row.id}-empty`}
            size="sm"
            title={
              props.row.mediaKind === "image"
                ? t("No other screenshots yet")
                : t("No other clips yet")
            }
          />
        }
      >
        {/* Leave the outgoing list in place until the new one arrives.
            The clip now playing cannot be opened again in the meantime. */}
        <For each={rows()} keyed={(row) => row.id}>
          {(row) => (
            <ClipCardTrigger
              row={row()}
              metaVariant="compact"
              inert={row().id === props.row.id}
              onOpen={open}
            />
          )}
        </For>
      </Show>
    </Show>
  )
}
