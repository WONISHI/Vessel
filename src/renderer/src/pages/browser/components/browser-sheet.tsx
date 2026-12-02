import { forwardRef, useContext, type ComponentPropsWithoutRef, type ElementRef } from "react"
import { SheetContent } from "@/components/ui/sheet"
import { siteAccentStyle } from "@/pages/browser/favicon-color"
import { BrowserSiteColorContext } from "./browser-site-color-context"

export const BrowserSheetContent = forwardRef<ElementRef<typeof SheetContent>, ComponentPropsWithoutRef<typeof SheetContent>>(function BrowserSheetContent({ style, ...props }, ref) {
  const color = useContext(BrowserSiteColorContext)
  return <SheetContent {...props} ref={ref} data-browser-sheet="" style={{ ...style, ...siteAccentStyle(color) }} />
})
