"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Drawer } from "vaul";

import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

/**
 * A centred window on a large screen. On a phone it is a sheet that comes up from the bottom, and
 * that a finger can hold, pull down or throw away. Both are the same Radix dialog underneath, so
 * titles, triggers, focus and Escape work alike.
 */
const Sheet = React.createContext<{ open: boolean; set: (open: boolean) => void } | null>(null);

function Dialog({
  open: given,
  defaultOpen = false,
  onOpenChange,
  children,
}: Pick<
  React.ComponentProps<typeof DialogPrimitive.Root>,
  "open" | "defaultOpen" | "onOpenChange" | "children"
>) {
  const phone = useIsMobile();
  const [own, setOwn] = React.useState(defaultOpen);
  const open = given ?? own;
  const set = (next: boolean) => {
    const change = () => {
      setOwn(next);
      onOpenChange?.(next);
    };
    // What a sheet holds is put together in small steps, so that an old phone keeps up.
    if (next && phone) React.startTransition(change);
    else change();
  };
  return (
    <Sheet.Provider value={phone ? { open, set } : null}>
      <DialogPrimitive.Root open={open} onOpenChange={set}>
        {children}
      </DialogPrimitive.Root>
    </Sheet.Provider>
  );
}

const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
const DialogClose = DialogPrimitive.Close;

const SHADE = "fixed inset-0 z-50 bg-[oklch(0.2_0.02_165/0.4)]";
const DialogOverlay = ({ className }: { className?: string }) => (
  <DialogPrimitive.Overlay
    className={cn(
      SHADE,
      "duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
  />
);

const CloseButton = () => (
  <DialogPrimitive.Close
    data-vaul-no-drag
    className="press absolute right-3.5 top-3.5 z-10 grid size-9 cursor-pointer place-items-center rounded-full bg-muted text-muted-foreground before:absolute before:-inset-1.5"
  >
    <X className="size-4.5" strokeWidth={2.25} />
    <span className="sr-only">Close</span>
  </DialogPrimitive.Close>
);

const DialogContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => {
  const sheet = React.useContext(Sheet);
  // A sheet measures the page when it is set up, which slows down a page change. So it is set up
  // the first time it opens.
  const used = React.useRef(false);
  const opener = React.useRef<Element | null>(null);
  if (sheet?.open && !used.current) {
    used.current = true;
    opener.current = document.activeElement;
  }
  if (sheet && !used.current) return null;
  if (sheet)
    return (
      <Drawer.Root open={sheet.open} onOpenChange={sheet.set} shouldScaleBackground={false}>
        <Drawer.Portal>
          <Drawer.Overlay className={SHADE} />
          <Drawer.Content
            ref={ref}
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-[1.75rem] bg-card outline-none"
            onCloseAutoFocus={() => {
              if (opener.current instanceof HTMLElement)
                opener.current.focus({ preventScroll: true });
            }}
            {...props}
          >
            <div
              aria-hidden
              className="mx-auto mt-2.5 h-[5px] w-9 shrink-0 rounded-full bg-foreground/15"
            />
            <CloseButton />
            <div
              className={cn(
                "grid min-h-0 flex-1 auto-rows-max gap-5 overflow-y-auto overscroll-contain px-5 pt-3",
                className,
                // The sheet sets the height itself; a second limit inside it would cut the end off.
                "max-h-none max-w-none pb-[calc(var(--inset-bottom)+1.5rem)]",
              )}
            >
              {children}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg auto-rows-max translate-x-[-50%] translate-y-[-50%] gap-5 rounded-3xl bg-card p-7 shadow-[var(--shadow-lift)] outline-none duration-250 ease-out data-[state=closed]:duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-[0.96] data-[state=open]:zoom-in-[0.96]",
          className,
        )}
        {...props}
      >
        {children}
        <CloseButton />
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = "DialogContent";

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col gap-1.5", className)} {...props} />
);

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
    {...props}
  />
);

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn("pr-12 text-2xl", className)} {...props} />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-[0.9375rem] leading-normal text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
