import { Suspense, useEffect, useLayoutEffect, useState } from "react"
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "@/components/ui/carousel"
import { lazyWithRetry } from "@/lib/lazy-retry"
import { DefaultGitHistoryGraph } from "./git-history-default"
import { historyGraphStyles, type HistoryGraphStyle } from "./history-diagram-data"
import type { GitPageModel } from "../hooks/use-git-page"
import "./history-diagram.css"

const Diagram = lazyWithRetry(() => import("./git-history-diagram"))

/** Shadcn/Embla supplies the slide motion; the toolbar button is the only paging control. */
export function HistoryGraphCarousel({ g, style, onStyleChange }: { g: GitPageModel; style: HistoryGraphStyle; onStyleChange: (style: HistoryGraphStyle) => void }) {
  const [api, setApi] = useState<CarouselApi>()
  const [options] = useState(() => ({ loop: true, watchDrag: false, startIndex: historyGraphStyles.findIndex((item) => item.id === style) }))
  const [previous, setPrevious] = useState(style)
  const [departing, setDeparting] = useState<HistoryGraphStyle>()
  if (previous !== style) {
    setDeparting(previous)
    setPrevious(style)
  }
  useLayoutEffect(() => {
    if (!api) return
    const index = historyGraphStyles.findIndex((item) => item.id === style)
    if (api.selectedScrollSnap() !== index) api.scrollTo(index, window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  }, [api, style])
  useEffect(() => {
    if (!api) return
    const select = () => onStyleChange(historyGraphStyles[api.selectedScrollSnap()].id)
    const settle = () => setDeparting(undefined)
    api.on("select", select)
    api.on("settle", settle)
    return () => {
      api.off("select", select)
      api.off("settle", settle)
    }
  }, [api, onStyleChange])
  useEffect(() => {
    // A reduced-motion jump or interrupted animation may not emit settle. Do not
    // retain a second SVG renderer indefinitely after a transition.
    const timer = setTimeout(() => setDeparting(undefined), 700)
    return () => clearTimeout(timer)
  }, [style])
  return (
    <Carousel
      opts={options}
      setApi={setApi}
      className="git-history-carousel min-h-0 flex-1"
      aria-label="提交树样式"
      tabIndex={0}
      onKeyDownCapture={(event) => {
        // Graph/list navigation keys belong to their own focused controls.
        if (event.target !== event.currentTarget) return
        if (event.key === "ArrowLeft") {
          event.preventDefault()
          api?.scrollPrev()
        }
        if (event.key === "ArrowRight") {
          event.preventDefault()
          api?.scrollNext()
        }
      }}
    >
      <CarouselContent className="!ml-0 h-full">
        {historyGraphStyles.map((item) => (
          <CarouselItem
            key={item.id}
            className="!pl-0 h-full"
            aria-label={item.label}
            aria-hidden={item.id !== style}
            inert={item.id !== style}
          >
            <div className="flex h-full min-h-0 flex-col">
              {(item.id === style || item.id === departing) &&
                (item.id === "default" ? (
                  <DefaultGitHistoryGraph g={g} />
                ) : (
                  <Suspense
                    fallback={
                      <p
                        role="status"
                        className="p-6 text-xs text-stone-500"
                      >
                        正在加载 {item.label} 提交树…
                      </p>
                    }
                  >
                    <Diagram
                      g={g}
                      kind={item.id}
                    />
                  </Suspense>
                ))}
            </div>
          </CarouselItem>
        ))}
      </CarouselContent>
    </Carousel>
  )
}
