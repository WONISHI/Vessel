import { cn } from "@/lib/utils"
import * as Primitive from "@radix-ui/react-context-menu"
import * as React from "react"

/** Renders the context menu sub content component. */
export const ContextMenuSubContent = React.forwardRef<React.ElementRef<typeof Primitive.SubContent>, React.ComponentPropsWithoutRef<typeof Primitive.SubContent>>(({ className, ...props }, ref) => (
  <Primitive.Portal>
    <Primitive.SubContent
      data-radix-context-menu-content=""
      ref={ref}
      className={cn("z-[250] min-w-44 overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-md dark:shadow-[0_12px_40px_rgba(0,0,0,0.7),0_2px_10px_rgba(0,0,0,0.5),0_0_0_1px_rgba(255,255,255,0.06)]", className)}
      {...props}
    />
  </Primitive.Portal>
))

ContextMenuSubContent.displayName = "ContextMenuSubContent"
