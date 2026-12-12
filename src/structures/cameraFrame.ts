/*
    Decoder for the Rust+ camera ray feed (AppCameraRays) as sent since the December 2026 update.

    Every message carries sampleCount samples of distance (0..1023, a fraction of the far plane), alignment
    (0..63, how much the surface faces the camera) and material (0..7). The image is cut into tiles of 4x5
    pixels and one pass delivers one pixel of every tile, so a full image takes 20 passes. sampleOffset is the
    position in that sequence. Samples are compressed with an adaptive binary range coder that predicts each one
    from its left and upper neighbour in the same pass.
*/

import type { AppCameraRays } from 'rustplus-ts';

const MAX_DISTANCE = 1023;
const TILE_WIDTH = 4, TILE_HEIGHT = 5, TILE_PIXELS = TILE_WIDTH * TILE_HEIGHT;

/* Order in which the 20 pixels of a tile are delivered. */
const TILE_X = [0, 2, 2, 0, 1, 3, 1, 3, 1, 3, 0, 2, 1, 3, 0, 2, 0, 1, 2, 3];
const TILE_Y = [0, 2, 0, 2, 1, 1, 3, 3, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 4];

const CLASS_SKY = 8, CLASS_ESCAPE = 9, CLASS_NONE = 10;
const PROBABILITY_COUNT = 7593;

/* Colour per material, as fractions. */
const MATERIAL_COLOURS = [
    [0.5, 0.5, 0.5], [0.8, 0.7, 0.7], [0.3, 0.7, 1], [0.6, 0.6, 0.6],
    [0.7, 0.7, 0.7], [0.8, 0.6, 0.4], [1, 0.4, 0.4], [1, 0.1, 0.1]
];

class RangeDecoder {
    private readonly probabilities = new Uint16Array(PROBABILITY_COUNT).fill(2048);
    private position = 0;
    private range = 4294967295;
    private code = 0;

    constructor(private readonly data: Uint8Array) {
        for (let i = 0; i < 5; i++) this.code = (this.code << 8 | this.nextByte()) >>> 0;
    }

    private nextByte() {
        return this.position < this.data.length ? this.data[this.position++] : 0;
    }

    private normalise() {
        while (this.range < 16777216) {
            this.range = (256 * this.range) >>> 0;
            this.code = (this.code << 8 | this.nextByte()) >>> 0;
        }
    }

    bit(context: number) {
        const p = this.probabilities[context], bound = (this.range >>> 12) * p;
        const value = this.code < bound ? 0 : 1;
        if (value === 0) {
            this.range = bound;
            this.probabilities[context] = p + (4096 - p >> 4);
        } else {
            this.code -= bound;
            this.range -= bound;
            this.probabilities[context] = p - (p >> 4);
        }
        this.normalise();
        return value;
    }

    raw(bits: number) {
        let value = 0;
        for (let i = 0; i < bits; i++) {
            this.range >>>= 1;
            const one = this.code >= this.range;
            if (one) this.code -= this.range;
            this.normalise();
            value = value << 1 | Number(one);
        }
        return value;
    }

    tree(context: number, bits: number) {
        let node = 1;
        for (let i = 0; i < bits; i++) node = node << 1 | this.bit(context + node);
        return node - (1 << bits);
    }

    magnitude(context: number) {
        let length = 0;
        /* Valid values need at most 10 bits. The cap keeps damaged data from looping. */
        while (length < 31 && this.bit(context + Math.min(length, 15))) length++;
        const base = context + 16 + 4 * Math.min(length, 15);
        let value = 1;
        for (let i = 0; i < length; i++) {
            value = value << 1 |
                (i === 0 ? this.bit(base) : i === 1 ? this.bit(base + 1 + (value & 1)) : this.raw(1));
        }
        return value - 1;
    }
}

function differenceBucket(d: number) {
    return d <= 2 ? d : d <= 4 ? 3 : d <= 8 ? 4 : d <= 16 ? 5 : d <= 64 ? 6 : 7;
}

/** Returns null when the data is damaged. */
export function decodeCameraRays(data: Uint8Array, count: number, sampleOffset: number, width: number,
    height: number) {
    const distance = new Uint16Array(count), alignment = new Uint8Array(count), material = new Uint8Array(count);

    /* First byte 1: uncompressed, three bytes per sample. */
    if (data[0] === 1) {
        for (let i = 0; i < count; i++) {
            const a = data[1 + 3 * i] ?? 0, b = data[2 + 3 * i] ?? 0;
            distance[i] = a << 2 | b >> 6;
            alignment[i] = b & 63;
            material[i] = data[3 + 3 * i] ?? 0;
        }
        return { distance, alignment, material };
    }

    const coder = new RangeDecoder(data);
    const across = Math.ceil(width / TILE_WIDTH), tiles = across * Math.ceil(height / TILE_HEIGHT);
    const classOf = (i: number) => {
        const m = material[i];
        if (distance[i] === MAX_DISTANCE && alignment[i] === 0 && m === 0) return CLASS_SKY;
        return m < 8 ? m : CLASS_ESCAPE;
    };
    const set = (i: number, d: number, a: number, m: number) => {
        distance[i] = d;
        alignment[i] = a;
        material[i] = m;
    };
    const copy = (to: number, from: number) => set(to, distance[from], alignment[from], material[from]);

    for (let i = 0; i < count; i++) {
        const tile = (sampleOffset + i) % (TILE_PIXELS * tiles) % tiles, column = tile % across;

        const left = i >= 1 && column > 0 ? i - 1 : -1;
        const up = i >= across && tile >= across ? i - across : -1;
        const upLeft = up >= 0 && column > 0 ? up - 1 : -1;
        const side = left >= 0 ? 2 : 3;
        const leftClass = left >= 0 ? classOf(left) : CLASS_NONE;
        const upClass = up >= 0 ? classOf(up) : CLASS_NONE;
        const neighbours = 11 * leftClass + upClass;

        if (left >= 0) {
            const equal = up >= 0 && distance[left] === distance[up] && alignment[left] === alignment[up] &&
                material[left] === material[up];
            if (coder.bit(2 * neighbours + Number(equal))) {
                copy(i, left);
                continue;
            }
            if (up >= 0 && !equal && coder.bit(242 + neighbours)) {
                copy(i, up);
                continue;
            }
        }

        const sampleClass = coder.tree(363 + 16 * neighbours, 4);
        if (sampleClass === CLASS_ESCAPE) {
            set(i, coder.raw(10), coder.raw(6), coder.raw(8));
            continue;
        }
        /* Damaged data. The model has no contexts for such a class. */
        if (sampleClass > CLASS_ESCAPE) return null;
        if (sampleClass === CLASS_SKY) {
            set(i, MAX_DISTANCE, 0, 0);
            continue;
        }

        const leftMatches = left >= 0 && leftClass === sampleClass;
        const upMatches = up >= 0 && upClass === sampleClass;

        let predicted = -1, bucket = 0;
        if (leftMatches && upMatches) {
            const a = distance[left], b = distance[up];
            if (upLeft >= 0 && classOf(upLeft) === sampleClass) {
                const c = distance[upLeft], high = Math.max(a, b), low = Math.min(a, b);
                predicted = c >= high ? low : c <= low ? high : a + b - c;
            } else predicted = a + b >> 1;
            bucket = differenceBucket(Math.abs(a - b));
        } else if (leftMatches || upMatches) {
            predicted = distance[leftMatches ? left : up];
            bucket = 1 + side;
        }

        let sampleDistance: number;
        if (predicted >= 0) {
            sampleDistance = predicted;
            if (coder.bit(2299 + 4 * (8 * sampleClass + bucket) + side)) {
                const negative = coder.bit(2619 + 8 * sampleClass + bucket);
                const amount = coder.magnitude(2699 + 80 * (4 * bucket + side)) + 1;
                sampleDistance += negative ? -amount : amount;
            }
        } else sampleDistance = coder.magnitude(5259 + 80 * sampleClass);

        let sampleAlignment: number;
        if (leftMatches || upMatches) {
            sampleAlignment = leftMatches && upMatches ? alignment[left] + alignment[up] + 1 >> 1 :
                alignment[leftMatches ? left : up];
            if (coder.bit(6059 + 2 * sampleClass + Number(sampleDistance === predicted))) {
                const negative = coder.bit(6079 + sampleClass);
                const amount = coder.magnitude(6089 + 80 * sampleClass) + 1;
                sampleAlignment += negative ? -amount : amount;
            }
        } else sampleAlignment = coder.tree(6889 + 64 * sampleClass, 6);

        set(i, sampleDistance, sampleAlignment, sampleClass);
    }

    return { distance, alignment, material };
}

/** Collects ray messages into one RGBA image. */
export class CameraFrame {
    readonly pixels: Uint8ClampedArray;
    private readonly seen: Uint8Array;
    private readonly across: number;
    private readonly tiles: number;
    private painted = 0;

    constructor(readonly width: number, readonly height: number) {
        this.pixels = new Uint8ClampedArray(width * height * 4);
        for (let i = 3; i < this.pixels.length; i += 4) this.pixels[i] = 255;
        this.seen = new Uint8Array(width * height);
        this.across = Math.ceil(width / TILE_WIDTH);
        this.tiles = this.across * Math.ceil(height / TILE_HEIGHT);
    }

    /** Share of the image that has received a sample, 0 to 1. */
    get coverage() {
        return this.painted / this.seen.length;
    }

    add({ rayData, sampleOffset, sampleCount = 0 }: AppCameraRays) {
        const cycle = TILE_PIXELS * this.tiles;
        if (rayData.length === 0 || sampleOffset < 0 || sampleCount <= 0 || sampleCount > cycle) return;
        const samples = decodeCameraRays(rayData, sampleCount, sampleOffset, this.width, this.height);
        if (!samples) return;
        const { distance, alignment, material } = samples;

        for (let i = 0; i < sampleCount; i++) {
            const sequence = (sampleOffset + i) % cycle;
            const pass = Math.floor(sequence / this.tiles), tile = sequence % this.tiles;
            const x = (tile % this.across) * TILE_WIDTH + TILE_X[pass];
            const y = Math.floor(tile / this.across) * TILE_HEIGHT + TILE_Y[pass];
            if (x >= this.width || y >= this.height) continue;

            /* Rows arrive bottom-up. */
            const pixel = (this.height - 1 - y) * this.width + x;
            if (!this.seen[pixel]) {
                this.seen[pixel] = 1;
                this.painted++;
            }
            if (distance[i] >= MAX_DISTANCE * 0.9) {
                /* Nothing within reach: sky. */
                this.pixels.set([22, 30, 40], 4 * pixel);
            } else {
                /* Lit by how much the surface faces the camera, dimmed with distance. */
                const light = 255 * (0.35 + 0.65 * (alignment[i] / 63)) * (1 - 0.55 * (distance[i] / MAX_DISTANCE));
                const colour = MATERIAL_COLOURS[material[i]] ?? MATERIAL_COLOURS[0];
                this.pixels.set(colour.map(c => c * light), 4 * pixel);
            }
        }
    }
}
