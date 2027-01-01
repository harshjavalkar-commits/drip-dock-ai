// Dresses the character in every kind of top with every kind of bottoms, and looks for bare skin at
// the waist. Needs the dev server on port 5173. Takes a few minutes.
import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.DRIPDOCK_CHROMIUM_PATH,
  args: ["--no-sandbox"],
});
const page = await browser.newPage();
await page.goto("http://127.0.0.1:5173/manifest.webmanifest");
await page.setContent("<body></body>");
const result = await page.evaluate(async () => {
  const { FigureStage } = await import("/src/lib/figure.ts");
  const { plainFabric } = await import("/src/lib/figure-fabric.ts");
  const width = 266;
  const height = 500;
  const box = document.createElement("div");
  box.style.cssText = `width:${width}px;height:${height}px`;
  const canvas = document.createElement("canvas");
  box.append(canvas);
  document.body.append(box);
  const stage = new FigureStage(canvas, false, () => {});
  const copy = document.createElement("canvas");
  Object.assign(copy, { width, height });
  const context = copy.getContext("2d", { willReadFrequently: true });

  const dressed = ([category, name = "", legs]) => {
    const item = { id: category + name, name, category, color: "White" };
    const fabric = plainFabric(item);
    return { item, fabric: legs ? { ...fabric, cut: { ...fabric.cut, legs } } : fabric };
  };
  const tops = [
    [["T-Shirts"]],
    [["Tops", "Tank top"]],
    [["Polos"]],
    [["Shirts"]],
    [["Sweaters"]],
    [["Hoodies"]],
    [["T-Shirts"], ["Jackets"]],
    [["Shirts"], ["Jackets"]],
    [["Shirts"], ["Coats"]],
  ];
  const wide = [1.6, 1.75, 1.9];
  const bottoms = [
    ["Trousers"],
    ["Trousers", "Wide trousers", wide],
    ["Jeans"],
    ["Jeans", "Wide jeans", wide],
    ["Shorts"],
    ["Shorts", "Wide shorts", wide],
    ["Skirts"],
  ];
  const bare = [];
  let views = 0;
  for (const body of ["male", "female"])
    for (const top of tops)
      for (const bottom of bottoms) {
        await stage.dress(
          [...top, bottom, ["Sneakers"]].map(dressed),
          {
            body,
            skin: "#ff00ff",
            hair: "none",
            hairColor: "#000000",
            pixel: false,
          },
          [body, top, bottom].join(),
        );
        // Columns beside the middle that no hand passes in front of, for each turn
        for (const [turn, from, to] of [
          [0, 89, 177],
          [0.6, 109, 157],
          [1.2, 138, 150],
          [Math.PI, 89, 177],
          [2.6, 109, 157],
        ]) {
          stage.angle = turn;
          stage.draw();
          context.clearRect(0, 0, width, height);
          context.drawImage(canvas, 0, 0, width, height);
          const { data } = context.getImageData(from, 265, to - from, 55);
          let skin = 0;
          for (let i = 0; i < data.length; i += 4)
            if (
              data[i] > 110 &&
              data[i + 2] > 90 &&
              data[i + 1] < Math.min(data[i], data[i + 2]) * 0.45
            )
              skin++;
          views++;
          if (skin > 1)
            bare.push(
              `${body}, ${top.join(" + ")}, ${bottom[1] || bottom[0]}, turned ${turn.toFixed(1)}: ${skin} px`,
            );
        }
      }
  return { views, bare };
});
await browser.close();
if (result.bare.length) {
  console.error(
    `FAIL: bare skin in ${result.bare.length} of ${result.views} views\n${result.bare.join("\n")}`,
  );
  process.exit(1);
}
console.log(`PASS: no bare skin at the waist in ${result.views} views.`);
