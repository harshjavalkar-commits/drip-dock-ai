import { Toaster as Sonner } from "sonner";

/** Short notes at the top, under the status bar, where they don't cover the dock or the thumb. */
export function Toaster(props: React.ComponentProps<typeof Sonner>) {
  return (
    <Sonner
      position="top-center"
      offset={{ top: "calc(var(--top) + 0.75rem)" }}
      mobileOffset={{ top: "calc(var(--top) + 0.625rem)", left: "1rem", right: "1rem" }}
      gap={10}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "glass flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-[0.9375rem] text-foreground",
          title: "font-semibold",
          description: "mt-0.5 text-sm text-muted-foreground",
          actionButton:
            "ml-auto shrink-0 rounded-full bg-primary px-3.5 py-1.5 text-sm font-semibold text-primary-foreground",
          icon: "shrink-0 text-primary",
          error: "[&_[data-icon]]:text-destructive",
        },
      }}
      {...props}
    />
  );
}
