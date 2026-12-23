// Run from a trusted project root with Playwright available.
const path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  assert = require("node:assert/strict");
const { chromium } = require(
  require.resolve("playwright", { paths: [process.cwd(), __dirname] }),
);
const film = require(path.resolve("film.json"));
(async () => {
  const options = { headless: true };
  if (process.env.CHROME_CHANNEL) options.channel = process.env.CHROME_CHANNEL;
  const b = await chromium.launch(options);
  try {
    const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
    let errors = [],
      outbound = [];
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.route(/^https?:/, (r) => {
      outbound.push(r.request().url());
      return r.abort();
    });
    await p.goto(pathToFileURL(path.resolve("out/movie.html")).href);
    await p.click("#play");
    await p.waitForFunction(() => music.currentTime > 0.25);
    await p.click("#play");
    await p.click("#sub");
    await p.click("#sound");
    assert(await p.evaluate(() => music.muted && music.paused && !caps));
    const target = Math.floor(film.frames * 0.6);
    const result = await p.evaluate(
      ([n, fps]) => {
        function seek(i) {
          pr.value = (i + 0.1) / fps;
          pr.dispatchEvent(new Event("input"));
          return scr.toDataURL();
        }
        const first = seek(n);
        seek(0);
        return [seek(n) === first, lastFrame];
      },
      [target, film.fps],
    );
    assert.deepEqual(result, [true, target]);
    const chapters=film.chapters ?? [];
    assert.equal(await p.isVisible("#pages"),chapters.length>1);
    await p.selectOption("#speed","0.85");
    assert.equal(await p.evaluate(()=>music.playbackRate),0.85);
    await p.selectOption("#speed","1");
    assert.equal(await p.evaluate(()=>music.playbackRate),1);
    if(chapters.length>1){
      for(const chapter of [...chapters].reverse()){
        await p.selectOption("#pages",String(chapter.frame));
        assert.equal(await p.evaluate(()=>lastFrame),chapter.frame);
      }
    }
    await p.click("#full");
    await p.waitForFunction(
      () => document.fullscreenElement || stage.classList.contains("full"),
    );
    await p.click("#full");
    await p.click("#sub");
    await p.click("#again");
    await p.waitForFunction(() => music.currentTime < 0.5 && !music.paused);
    await p.evaluate(() => {
      pr.value = duration - 0.35;
      pr.dispatchEvent(new Event("input"));
    });
    await p.waitForFunction(() => music.ended);
    assert.equal(await p.evaluate(() => lastFrame), film.frames - 1);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.reload();
    await p.click("#play");
    await p.waitForFunction(() => music.currentTime > 0.25);
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    assert.deepEqual(outbound, []);
    console.log(
      "PASS",
      film.title,
      film.frames,
      "frames;",chapters.length,"chapters, speed, replay, seek, captions, mute, fullscreen, offline, 390px viewport",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
