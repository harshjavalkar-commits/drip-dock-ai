import { createFileRoute, redirect } from "@tanstack/react-router";

/** Studio became Outfits. Old links and bookmarks still open the same look there. */
export const Route = createFileRoute("/_authenticated/studio")({
  validateSearch: (search: Record<string, unknown>) => search,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/outfits", search, replace: true });
  },
});
