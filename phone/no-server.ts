/**
 * Stands in for @tanstack/react-start in the phone app, which has no server of its own.
 * Screens that need one are hidden there, so reaching this is a bug worth a clear message.
 */
const unavailable = async (): Promise<never> => {
  throw new Error("This only works on the DripDock website for now.");
};
const chain: Record<string, unknown> = {};
for (const step of ["middleware", "inputValidator", "validator", "client", "server"])
  chain[step] = () => chain;
chain["handler"] = () => unavailable;

export const createServerFn = () => chain;
export const createMiddleware = () => chain;
export const useServerFn = <T>(fn: T) => fn;
export const getRequest = unavailable;
