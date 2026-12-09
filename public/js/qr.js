const VERSION = 4;
const SIZE = 17 + VERSION * 4;
const DATA_CODEWORDS = 80;
const ERROR_CODEWORDS = 20;

function multiplyInField(left, right) {
  let product = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    if ((right >>> bit) & 1) product ^= left;
  }
  return product;
}

function powerOfTwo(exponent) {
  let value = 1;
  for (let index = 0; index < exponent; index += 1) value = multiplyInField(value, 2);
  return value;
}

function errorCorrection(data) {
  let generator = [1];
  for (let degree = 0; degree < ERROR_CODEWORDS; degree += 1) {
    const next = new Array(generator.length + 1).fill(0);
    for (let index = 0; index < generator.length; index += 1) {
      next[index] ^= generator[index];
      next[index + 1] ^= multiplyInField(generator[index], powerOfTwo(degree));
    }
    generator = next;
  }

  const remainder = [...data, ...new Array(ERROR_CODEWORDS).fill(0)];
  for (let index = 0; index < data.length; index += 1) {
    const factor = remainder[index];
    if (factor === 0) continue;
    for (let offset = 0; offset < generator.length; offset += 1) {
      remainder[index + offset] ^= multiplyInField(generator[offset], factor);
    }
  }
  return remainder.slice(data.length);
}

function appendBits(bits, value, length) {
  for (let index = length - 1; index >= 0; index -= 1) {
    bits.push((value >>> index) & 1);
  }
}

function encodeData(text) {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 78) {
    throw new RangeError('Ticket code is too long for the QR encoder');
  }
  const bits = [];
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, 8);
  for (const byte of bytes) appendBits(bits, byte, 8);
  appendBits(bits, 0, Math.min(4, DATA_CODEWORDS * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let index = 0; index < bits.length; index += 8) {
    data.push(bits.slice(index, index + 8).reduce((value, bit) => (value << 1) | bit, 0));
  }
  for (let pad = 0; data.length < DATA_CODEWORDS; pad += 1) {
    data.push(pad % 2 === 0 ? 0xec : 0x11);
  }
  return [...data, ...errorCorrection(data)];
}

function blankMatrix() {
  return Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));
}

function setFinder(matrix, centerX, centerY) {
  for (let deltaY = -4; deltaY <= 4; deltaY += 1) {
    for (let deltaX = -4; deltaX <= 4; deltaX += 1) {
      const x = centerX + deltaX;
      const y = centerY + deltaY;
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
      const distance = Math.max(Math.abs(deltaX), Math.abs(deltaY));
      matrix[y][x] = distance === 4 ? false : distance === 3 || distance <= 1;
    }
  }
}

function setAlignment(matrix, centerX, centerY) {
  for (let deltaY = -2; deltaY <= 2; deltaY += 1) {
    for (let deltaX = -2; deltaX <= 2; deltaX += 1) {
      const distance = Math.max(Math.abs(deltaX), Math.abs(deltaY));
      matrix[centerY + deltaY][centerX + deltaX] = distance === 2 || distance === 0;
    }
  }
}

function formatBits(mask) {
  const data = (0b01 << 3) | mask;
  let remainder = data << 10;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((remainder >>> bit) & 1) remainder ^= 0x537 << (bit - 10);
  }
  return ((data << 10) | remainder) ^ 0x5412;
}

function setFormat(matrix, mask) {
  const bits = formatBits(mask);
  const set = (x, y, index) => {
    matrix[y][x] = ((bits >>> index) & 1) !== 0;
  };
  for (let index = 0; index <= 5; index += 1) set(8, index, index);
  set(8, 7, 6);
  set(8, 8, 7);
  set(7, 8, 8);
  for (let index = 9; index < 15; index += 1) set(14 - index, 8, index);
  for (let index = 0; index < 8; index += 1) set(SIZE - 1 - index, 8, index);
  for (let index = 8; index < 15; index += 1) set(8, SIZE - 15 + index, index);
  matrix[SIZE - 8][8] = true;
}

function isMasked(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return (x * y) % 2 + (x * y) % 3 === 0;
    case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
    default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
  }
}

function placeData(matrix, codewords, mask) {
  const bits = [];
  for (const codeword of codewords) appendBits(bits, codeword, 8);
  let bitIndex = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right -= 1;
    for (let vertical = 0; vertical < SIZE; vertical += 1) {
      const y = ((right + 1) & 2) === 0 ? SIZE - 1 - vertical : vertical;
      for (let offset = 0; offset < 2; offset += 1) {
        const x = right - offset;
        if (matrix[y][x] !== null) continue;
        const bit = bitIndex < bits.length ? bits[bitIndex] === 1 : false;
        matrix[y][x] = bit !== isMasked(mask, x, y);
        bitIndex += 1;
      }
    }
  }
}

function penalty(matrix) {
  let score = 0;
  const lines = [...matrix, ...matrix[0].map((_, x) => matrix.map((row) => row[x]))];
  for (const line of lines) {
    let runColor = line[0];
    let runLength = 1;
    for (let index = 1; index < line.length; index += 1) {
      if (line[index] === runColor) {
        runLength += 1;
      } else {
        if (runLength >= 5) score += runLength - 2;
        runColor = line[index];
        runLength = 1;
      }
    }
    if (runLength >= 5) score += runLength - 2;

    const pattern = line.map((value) => value ? '1' : '0').join('');
    for (let index = 0; index <= pattern.length - 11; index += 1) {
      const section = pattern.slice(index, index + 11);
      if (section === '00001011101' || section === '10111010000') score += 40;
    }
  }
  for (let y = 0; y < SIZE - 1; y += 1) {
    for (let x = 0; x < SIZE - 1; x += 1) {
      const color = matrix[y][x];
      if (
        matrix[y][x + 1] === color &&
        matrix[y + 1][x] === color &&
        matrix[y + 1][x + 1] === color
      ) score += 3;
    }
  }
  const darkModules = matrix.flat().filter(Boolean).length;
  score += Math.floor(Math.abs((darkModules * 100) / (SIZE * SIZE) - 50) / 5) * 10;
  return score;
}

function encode(text) {
  const codewords = encodeData(text);
  let chosen;
  let chosenPenalty = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const matrix = blankMatrix();
    setFinder(matrix, 3, 3);
    setFinder(matrix, SIZE - 4, 3);
    setFinder(matrix, 3, SIZE - 4);
    setAlignment(matrix, 26, 26);
    for (let index = 8; index < SIZE - 8; index += 1) {
      if (matrix[6][index] === null) matrix[6][index] = index % 2 === 0;
      if (matrix[index][6] === null) matrix[index][6] = index % 2 === 0;
    }
    setFormat(matrix, mask);
    placeData(matrix, codewords, mask);
    const currentPenalty = penalty(matrix);
    if (currentPenalty < chosenPenalty) {
      chosen = matrix;
      chosenPenalty = currentPenalty;
    }
  }
  return chosen;
}

export function renderQrCode(canvas, value) {
  if (!(canvas instanceof HTMLCanvasElement) || typeof value !== 'string' || value.length === 0) {
    throw new TypeError('A canvas and non-empty QR value are required');
  }
  const matrix = encode(value);
  const quietZone = 4;
  const totalSize = SIZE + quietZone * 2;
  const pixelSize = 256;
  const scale = pixelSize / totalSize;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D rendering is unavailable');

  canvas.width = pixelSize;
  canvas.height = pixelSize;
  context.imageSmoothingEnabled = false;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, pixelSize, pixelSize);
  context.fillStyle = '#000000';
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      if (!matrix[y][x]) continue;
      const left = Math.floor((x + quietZone) * scale);
      const top = Math.floor((y + quietZone) * scale);
      const right = Math.floor((x + quietZone + 1) * scale);
      const bottom = Math.floor((y + quietZone + 1) * scale);
      context.fillRect(left, top, right - left, bottom - top);
    }
  }
}
