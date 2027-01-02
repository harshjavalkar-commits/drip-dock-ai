/** What the Android app adds to the page. See android/src. Absent in a browser. */
type Native = {
  /** Keeps the screen on and hides the system bars. */
  display: (on: boolean) => void;
  /** Opens Android's screen saver settings, where DripDock can be chosen. */
  openScreenSaver: () => void;
  /** Height of the status bar, which the page reaches up behind. */
  top?: () => number;
  /** Light icons in the status bar, for a dark picture behind them. */
  lightIcons?: (on: boolean) => void;
  /** Hands a picture, as base64, to Android's share sheet. */
  share?: (name: string, type: string, data: string) => void;
  /** A short, light vibration, if the phone has touch feedback turned on. */
  tick?: () => void;
};
declare global {
  interface ImportMetaEnv {
    readonly VITE_PHONE?: string;
    readonly VITE_DEMO?: string;
  }
  interface Window {
    DripDockApp?: Native;
    /** Called by the Android app for the back button. True when the page used it. */
    dripdockBack?: (() => boolean) | undefined;
  }
}
export const native = typeof window === "undefined" ? undefined : window.DripDockApp;

/** Running as the phone app or the demo, without the website's server. */
export const SERVERLESS = import.meta.env.VITE_PHONE === "1";
export const DEMO = import.meta.env.VITE_DEMO === "1";

/** Links in emails have to open the website: nothing else can reach the app's own address. */
export const siteOrigin = () =>
  SERVERLESS ? "https://drip-dock-ai.lovable.app" : window.location.origin;
