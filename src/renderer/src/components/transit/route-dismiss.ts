import { useEffect, useRef } from "react"
import { useLocation } from "react-router-dom"
import { selectTransit } from "./state"

/** Dismiss the panel on navigation; keep saved fragments and pending file writes. */
export function useDismissTransitOnNavigation() {
  const { pathname, search, hash } = useLocation()
  const route = pathname + search + hash
  const previous = useRef(route)
  useEffect(() => {
    if (previous.current === route) return
    previous.current = route
    selectTransit(null)
  }, [route])
}
