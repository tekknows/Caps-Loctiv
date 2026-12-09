const fs = require("node:fs");
const path = require("node:path");

const width = 480;
const height = 270;
const frameCount = 20;
const outputPath = path.resolve(__dirname, "..", "..", "admin", "assets", "images", "login-background.gif");
const lightOutputPath = path.resolve(__dirname, "..", "..", "admin", "assets", "images", "login-background-light.gif");

function makePalette(lightMode) {
  const darkStops = [
    [0, [5, 11, 23]],
    [72, [7, 18, 37]],
    [142, [10, 31, 65]],
    [204, [18, 53, 105]],
    [255, [38, 91, 166]]
  ];
  const lightStops = [
    [0, [244, 247, 252]],
    [72, [227, 236, 248]],
    [142, [193, 215, 241]],
    [204, [151, 190, 231]],
    [255, [105, 158, 216]]
  ];
  const stops = lightMode ? lightStops : darkStops;
  const palette = [];

  for (let index = 0; index < 256; index += 1) {
    let lower = stops[0];
    let upper = stops[stops.length - 1];
    for (let stop = 1; stop < stops.length; stop += 1) {
      if (index <= stops[stop][0]) {
        lower = stops[stop - 1];
        upper = stops[stop];
        break;
      }
    }

    const amount = (index - lower[0]) / (upper[0] - lower[0]);
    for (let channel = 0; channel < 3; channel += 1) {
      palette.push(Math.round(lower[1][channel] + (upper[1][channel] - lower[1][channel]) * amount));
    }
  }
  return palette;
}

function encodeLzw(pixels) {
  const CLEAR = 256;
  const END = 257;
  const output = [];
  let accumulator = 0;
  let bitCount = 0;

  function writeCode(code) {
    accumulator |= code << bitCount;
    bitCount += 9;
    while (bitCount >= 8) {
      output.push(accumulator & 255);
      accumulator >>>= 8;
      bitCount -= 8;
    }
  }

  let dictionary = new Map();
  let nextCode = 258;
  const reset = () => {
    dictionary = new Map();
    nextCode = 258;
  };

  writeCode(CLEAR);
  let phrase = pixels[0];

  for (let index = 1; index < pixels.length; index += 1) {
    const pixel = pixels[index];
    const key = phrase * 256 + pixel;
    const match = dictionary.get(key);
    if (match !== undefined) {
      phrase = match;
      continue;
    }

    writeCode(phrase);
    if (nextCode < 510) {
      dictionary.set(key, nextCode);
      nextCode += 1;
    } else {
      writeCode(CLEAR);
      reset();
    }
    phrase = pixel;
  }

  writeCode(phrase);
  writeCode(END);
  if (bitCount > 0) output.push(accumulator & 255);
  return output;
}

function framePixels(frame) {
  const pixels = new Uint8Array(width * height);
  const phase = (frame / frameCount) * Math.PI * 2;

  for (let y = 0; y < height; y += 1) {
    const ny = y / height;
    for (let x = 0; x < width; x += 1) {
      const nx = x / width;
      const ribbonOne = 0.30 + 0.12 * Math.sin(nx * Math.PI * 2 + phase) +
        0.035 * Math.sin(nx * Math.PI * 4 - phase * 0.65);
      const ribbonTwo = 0.66 + 0.10 * Math.sin(nx * Math.PI * 2 - phase + 1.4);
      const ribbonThree = 0.88 + 0.045 * Math.cos(nx * Math.PI * 2 + phase * 0.8);
      const distanceOne = Math.abs(ny - ribbonOne);
      const distanceTwo = Math.abs(ny - ribbonTwo);
      const distanceThree = Math.abs(ny - ribbonThree);
      const glow =
        Math.exp(-(distanceOne ** 2) / 0.0016) * 105 +
        Math.exp(-(distanceOne ** 2) / 0.022) * 20 +
        Math.exp(-(distanceTwo ** 2) / 0.0025) * 72 +
        Math.exp(-(distanceTwo ** 2) / 0.03) * 14 +
        Math.exp(-(distanceThree ** 2) / 0.0018) * 48 +
        Math.exp(-(distanceThree ** 2) / 0.025) * 10;
      const atmosphericGlow =
        Math.exp(-(((nx - 0.78) ** 2) / 0.13 + ((ny - 0.18) ** 2) / 0.22)) * 18;
      const gradient = (1 - ny) * 8 + nx * 5;
      const shimmer = Math.sin(nx * 11 + ny * 7 - phase) * 2.5;
      const value = 5 + gradient + glow + atmosphericGlow + shimmer;
      pixels[y * width + x] = Math.max(0, Math.min(255, Math.round(value)));
    }
  }

  return pixels;
}

function appendSubBlocks(target, bytes) {
  for (let offset = 0; offset < bytes.length; offset += 255) {
    const block = bytes.slice(offset, offset + 255);
    target.push(block.length, ...block);
  }
  target.push(0);
}

function makeGif(lightMode) {
  const bytes = [
    ...Buffer.from("GIF89a"),
    width & 255, width >> 8,
    height & 255, height >> 8,
    0xF7, 0, 0,
    ...makePalette(lightMode),
    0x21, 0xFF, 0x0B, ...Buffer.from("NETSCAPE2.0"),
    0x03, 0x01, 0x00, 0x00, 0x00
  ];

  for (let frame = 0; frame < frameCount; frame += 1) {
    const compressed = encodeLzw(framePixels(frame));
    bytes.push(
      0x21, 0xF9, 0x04, 0x00, 8, 0, 0, 0,
      0x2C, 0, 0, 0, 0,
      width & 255, width >> 8,
      height & 255, height >> 8,
      0x00,
      0x08
    );
    appendSubBlocks(bytes, compressed);
  }

  bytes.push(0x3B);
  return Buffer.from(bytes);
}

for (const [pathName, lightMode] of [[outputPath, false], [lightOutputPath, true]]) {
  const gif = makeGif(lightMode);
  fs.writeFileSync(pathName, gif);
  console.log(`Created ${pathName} (${gif.length.toLocaleString()} bytes, ${frameCount} frames).`);
}
