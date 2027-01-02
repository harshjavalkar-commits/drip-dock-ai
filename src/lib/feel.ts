import type { AnyRouter } from "@tanstack/react-router";
import { native } from "@/lib/native";

/** Where the picture on Home reaches up behind the status bar. Wider, it sits inside a card. */
export const STAGE_AT_TOP = "(max-width: 767px)";

/** A light tick under the finger, on the phones and browsers that can do it. */
export function tick() {
  if (native?.tick) native.tick();
  else if (typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive)
    navigator.vibrate?.(8);
}

/** The five places in the dock. Switching between them isn't a step forward or back. */
export const PLACES = ["/home", "/dock", "/outfits", "/stylist", "/calendar"];

export const PIECE = "vt-piece";
let opened: string | null = null;
/** Whether this tile's piece was the last one opened, so that the piece can return to it. */
export const wasOpened = (tile: string) => opened === tile;
/** Call when a tile is tapped: only that tile may carry the name that the browser animates. */
export function openPiece(tile: Element) {
  const picture = tile.querySelector("[data-tile]");
  document.querySelectorAll(`.${PIECE}`).forEach((other) => other.classList.remove(PIECE));
  picture?.classList.add(PIECE);
  opened = picture?.getAttribute("data-tile") ?? null;
}

type Step = { pathname: string; state: { __TSR_index?: number } };
/** Chooses how one page gives way to the next. See "Going from page to page" in styles.css. */
export const pageTransition: Exclude<
  AnyRouter["options"]["defaultViewTransition"],
  boolean | undefined
> = {
  types: ({ fromLocation, toLocation, pathChanged }) => {
    if (!fromLocation || !pathChanged) return false;
    const from = fromLocation as Step;
    const to = toLocation as Step;
    // The character starts up as the display opens, which would hold a moving page still.
    if (from.pathname === "/today" || to.pathname === "/today") return false;
    if (from.pathname.startsWith("/item/") || to.pathname.startsWith("/item/")) return ["piece"];
    if (PLACES.includes(from.pathname) && PLACES.includes(to.pathname)) return false; // See AppShell.
    return [(to.state.__TSR_index ?? 0) < (from.state.__TSR_index ?? 0) ? "pop" : "push"];
  },
};

/** Steps inside a page that "back" should leave first, newest last. */
const steps: (() => void)[] = [];

/** While a step is open, the Back button and Android's back gesture call `leave` instead. */
export function onBack(leave: () => void) {
  steps.push(leave);
  return () => void steps.splice(steps.indexOf(leave), 1);
}

/** Leaves the newest open step. False when there is none, so the page itself can go back. */
export function leaveStep() {
  const leave = steps.at(-1);
  leave?.();
  return !!leave;
}

const behind = { night: false, covered: false };
/** Tells Android what its status bar lies on, so that the clock there stays readable. */
export function underStatusBar(change: Partial<typeof behind>) {
  Object.assign(behind, change);
  native?.lightIcons?.(behind.night && !behind.covered);
}
