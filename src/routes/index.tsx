import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Bookmark, ImagePlus, Share2, Sparkles } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DripDock. Your wardrobe. Your world." },
      {
        name: "description",
        content:
          "DripDock turns the clothes you already own into outfits worth wearing. Collect your real clothes, style them on a canvas and share your signature looks.",
      },
      { property: "og:title", content: "DripDock — Your wardrobe. Your world." },
      {
        property: "og:description",
        content:
          "DripDock turns the clothes you already own into outfits worth wearing. Collect your real clothes, style them on a canvas and share your signature looks.",
      },
    ],
  }),
  component: Landing,
});

const FEATURES = [
  {
    icon: ImagePlus,
    title: "Collect your pieces",
    body: "Bring photos or ready-made cutouts. Give each piece a name and start styling. Your original photo stays safe.",
  },
  {
    icon: Sparkles,
    title: "Make a look",
    body: "Pick your favourites, lock a piece, and shuffle the rest. A personal outfit board made from your actual wardrobe.",
  },
  {
    icon: Share2,
    title: "Your own cover story",
    body: "Give your look an editorial finish. Export a card, then share it wherever your friends are.",
  },
  {
    icon: Bookmark,
    title: "Keep the good ones",
    body: "Save your signature combinations and return to remix them. Your style, building one look at a time.",
  },
];

function Landing() {
  return (
    <div className="min-h-dvh pt-(--top)">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <span className="text-xl font-bold tracking-[-0.03em]">DripDock</span>
        <Link to="/auth" className="chip h-11 px-5">
          Sign in
        </Link>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-20 pt-10 sm:pt-20">
        <div className="rise max-w-3xl">
          <h1 className="text-5xl font-bold leading-none tracking-[-0.045em] sm:text-7xl">
            Your wardrobe.
            <br />
            Your world.
            <br />
            Worn your way.
          </h1>
          <p className="mt-7 max-w-lg text-base leading-relaxed text-muted-foreground">
            Turn your real clothes into a personal fashion world. Collect your favourite pieces,
            remix them into outfit cards, and give your everyday style a little main-character
            energy.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              to="/auth"
              className="press inline-flex h-13 items-center gap-2 rounded-full bg-primary px-6 font-semibold text-primary-foreground"
            >
              Create your first look
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
            <Link
              to="/auth"
              className="press inline-flex h-13 items-center rounded-full bg-card px-6 font-semibold shadow-[var(--shadow-soft)]"
            >
              Create an account
            </Link>
          </div>
        </div>

        <div className="stagger mt-16 grid gap-3 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <article key={feature.title} className="surface p-7">
              <feature.icon className="size-6 text-primary" strokeWidth={1.7} />
              <h2 className="mt-5 text-xl">{feature.title}</h2>
              <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
                {feature.body}
              </p>
            </article>
          ))}
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-6xl px-6 py-8 text-xs text-muted-foreground">
          DripDock — Your wardrobe. Your world.
        </div>
      </footer>
    </div>
  );
}
