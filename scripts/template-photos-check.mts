// Self-check of the template-picture rule (src/scraper/templatePhotos.ts, quality colleague 2026-11-30).
//   npx tsx scripts/template-photos-check.mts      → „OK n” or the failing cases, exit 1
import { isTemplateImage, isTemplateImgTag } from "../src/scraper/templatePhotos.js";
import { domImages } from "../src/scraper/sources/portals/extract.js";

const cases: [string, boolean, boolean][] = [
  // url, on own site, expected
  ["https://zemplentourist.hu/uploads/slide_offer/88d13fdf0da2dd1c609555d662068633dcd5b16f.jpg", true, true],
  ["https://zemplentourist.hu/uploads/mini_offer/0b8d0913757bf09b05034935cb38803d27e4248f.jpg", false, true],
  ["https://marcali.helyivilaga.hu/upload/offer/tmb/0000000003_20191017_01.png", false, true],
  ["https://istvanhotel.hu/promo_pics/img_86.jpg", true, true],
  ["http://www.veronapanzio.hu/images/pizza-akcio-ff.png", true, true],
  ["https://example-portal.hu/img/slider/1.jpg", false, true],
  ["https://example-portal.hu/img/header/top.jpg", false, true],
  ["https://villa-own.hr/images/slider/terrace.jpg", true, false], // the own site's slider is its own photos
  ["https://villa-own.hr/images/header/house.jpg", true, false],
  ["https://szallas.example/photos/12345/large.jpg", false, false],
  ["https://example.hu/uploads/headerless-room.jpg", false, false],
  ["https://example.hu/gallery/offerta-camera.jpg", false, false], // „offerta” is not the „offer” segment
  ["https://example.hu/pics/bannerman-house.jpg", false, false],
];
const fails: string[] = [];
for (const [u, own, want] of cases) if (isTemplateImage(u, own) !== want) fails.push(`isTemplateImage(${u}, ${own}) ≠ ${want}`);
const tags: [string, boolean][] = [
  ['<img class="swiper-slide" src="a.jpg">', true],
  ['<img class="slider-item active" src="a.jpg">', true],
  ['<img id="banner" src="a.jpg">', true],
  ['<img class="gallery-photo" src="a.jpg">', false],
  ['<img class="slideshowless" src="a.jpg">', false],
];
for (const [t, want] of tags) if (isTemplateImgTag(t) !== want) fails.push(`isTemplateImgTag(${t}) ≠ ${want}`);
const html = '<img class="slider-item" src="/u/a.jpg"><img src="/uploads/slide_offer/b.jpg"><img src="/gallery/c.jpg">';
const got = domImages(html, "https://portal.example/listing/1").map((i) => i.url);
if (got.length !== 1 || !got[0]!.endsWith("/gallery/c.jpg")) fails.push(`domImages → ${JSON.stringify(got)}`);
if (fails.length) {
  console.log(fails.join("\n"));
  process.exit(1);
}
console.log(`OK ${cases.length + tags.length + 1}`);
