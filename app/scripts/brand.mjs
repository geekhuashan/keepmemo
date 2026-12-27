// From the repo root: node app/scripts/brand.mjs [--check]
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tauri from '@tauri-apps/cli';

// Use the workspace's existing image dependency.
const sharp = createRequire(new URL('../../server/package.json', import.meta.url))('sharp');
const app = fileURLToPath(new URL('../', import.meta.url));
const check = process.argv.includes('--check');
const read = name => readFileSync(resolve(app, name), 'utf8');
let total = 0;
function output(name, data) {
  const file = resolve(app, name);
  if (check) {
    if (!existsSync(file) || !readFileSync(file).equals(Buffer.from(data))) {
      throw new Error(`Stale brand asset: ${name}. Run bun run icon in app/.`);
    }
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  total++;
}

const source = read('public/logo.svg');
const tile = source.match(/<rect id="tile" [^>]+\/>/)[0];
const mint = tile.match(/fill="(#[\dA-F]{6})"/i)[1];
const square = tile.replace(/ rx="\d+"/, '');
const notes = source.slice(source.indexOf('<g id="notes"'), source.lastIndexOf('</svg>')).trim();
const forest = notes.match(/<rect id="front" [^>]*fill="(#[\dA-F]{6})"/i)[1];
const onTile = (size, base = square, mark = notes) => source.replace(tile, base)
  .replace(notes, `<g transform="translate(200 200) scale(${size}) translate(-200 -200)">${mark}</g>`);
const opaque = source.replace(tile, square);
const render = (svg, size) => sharp(Buffer.from(svg), { density: 72 * Math.min(2048, size * 4) / 128 }).resize(size);
const png = (size, svg = source, solid = false) => {
  const image = render(svg, size);
  return (solid ? image.removeAlpha() : image).png({ compressionLevel: 9 }).toBuffer();
};

output('app-icon.png', await png(1024));
output('public/logo.png', await png(512));
for (const name of ['favicon', 'keepmemo-mark']) output(`public/${name}.svg`, source);
output('public/loading.gif', await render(source, 128).gif().toBuffer());
for (const size of [30, 44, 71, 89, 107, 142, 150, 192, 284, 310]) {
  const name = `Square${size}x${size}Logo.png`;
  const data = await png(size);
  output('public/icons/' + name, data);
  if (size !== 192) output('src-tauri/icons/' + name, data);
}
for (const size of [120, 152, 167, 180]) {
  output(`public/icons/apple-touch-icon-${size}.png`, await png(size, opaque, true));
}
// Leave the full motif inside the PWA maskable icon's central 80% diameter.
output('public/icons/maskable-512.png', await png(512, onTile(0.78), true));

const lettering = read('scripts/wordmark.svg').split('<title>KeepMemo</title>')[1].split('</svg>')[0];
for (const [theme, color] of [['dark', forest], ['light', '#FFFFFF']]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300" viewBox="0 0 900 300">
    <g transform="translate(45 45) scale(.525)">${tile}${notes}</g>
    <g transform="translate(296 99) scale(.94)" color="${color}">${lettering}</g>
  </svg>`;
  output(`public/logo-${theme}-title.png`, await sharp(Buffer.from(svg), { density: 144 }).resize(900).png().toBuffer());
}

// iOS applies the icon mask itself. The launch image uses the same rounded artwork as React.
const apple = 'src-tauri/gen/apple/Assets.xcassets';
output(`${apple}/LaunchMark.imageset/LaunchMark.svg`, source);
const catalog = `${apple}/AppIcon.appiconset`;
for (const item of JSON.parse(read(catalog + '/Contents.json')).images) {
  const size = parseFloat(item.size) * parseFloat(item.scale);
  const data = await png(size, opaque, true);
  output(`${catalog}/${item.filename}`, data);
  output('src-tauri/icons/ios/' + item.filename, data);
}

// Adaptive icons use a 108 dp canvas with a central 66 dp safe circle.
// Cut the K out of the silhouette so it stays legible when Android applies a single tint.
const android = 'src-tauri/gen/android/app/src/main/res';
const mask = notes.replace(/fill="#\w+"/g, 'fill="white"').replace(/stroke="#\w+"/g, 'stroke="black"')
  .replace('id="front"', 'id="front" stroke="black" stroke-width="9"');
const monochrome = onTile(0.59, '', `<mask id="shape">${mask}</mask><rect width="400" height="400" fill="white" mask="url(#shape)"/>`);
const circle = onTile(0.89, tile.replace('rx="90"', 'rx="200"'));
for (const [density, scale] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const prefix = `${android}/mipmap-${density}/ic_launcher`;
  output(prefix + '.png', await png(48 * scale));
  output(prefix + '_round.png', await png(48 * scale, circle));
  output(prefix + '_background.png', await png(108 * scale, source.replace(tile, square).replace(notes, ''), true));
  output(prefix + '_foreground.png', await png(108 * scale, onTile(0.59, '')));
  output(prefix + '_monochrome.png', await png(108 * scale, monochrome));
}
const colors = android + '/values/colors.xml';
output(colors, read(colors).replace(/(<color name="keepmemo_icon_background">)#[\dA-F]+/i, '$1' + mint));

// Tauri writes native ICO and ICNS containers. Keep its default mobile assets out of the project.
function stableIcns(data) {
  // The CLI emits the icon records in hash-map order. Preserve each record verbatim.
  const records = [];
  for (let offset = 8; offset < data.length;) {
    const length = data.readUInt32BE(offset + 4);
    if (length < 8 || offset + length > data.length) throw new Error('Invalid ICNS record');
    records.push(data.subarray(offset, offset + length));
    offset += length;
  }
  return Buffer.concat([data.subarray(0, 8), ...records.sort(Buffer.compare)]);
}

for (const [name, size] of Object.entries({ '32x32': 32, '64x64': 64, '128x128': 128, '128x128@2x': 256, icon: 256, StoreLogo: 50 })) {
  output(`src-tauri/icons/${name}.png`, await png(size));
}
const temp = mkdtempSync(join(tmpdir(), 'keepmemo-icons-'));
const cwd = process.cwd();
try {
  process.chdir(temp);
  await tauri.run(['icon', join(app, 'public/logo.svg'), '--output', temp], 'tauri');
  for (const ext of ['ico', 'icns']) {
    const data = readFileSync(join(temp, 'icon.' + ext));
    output('src-tauri/icons/icon.' + ext, ext === 'icns' ? stableIcns(data) : data);
    if (ext === 'ico') output('public/favicon.ico', data);
  }
} finally {
  process.chdir(cwd);
  rmSync(temp, { recursive: true, force: true });
}
console.log(`${check ? 'Checked' : 'Generated'} ${total} KeepMemo brand assets.`);
