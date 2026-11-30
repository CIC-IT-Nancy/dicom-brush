const toMutableBytes = (value: unknown): Uint8Array => {
    if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
    }

    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }

    throw new Error('Unsupported overlay data format.');
};

const toUint8Array = (value: unknown): Uint8Array => {
    if (value instanceof Uint8Array) {
        return value;
    }

    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }

    if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
    }

    throw new Error('Invalid pixel data format');
};

const toArrayBuffer = (frame: ArrayBuffer | Uint8Array): ArrayBuffer => {
    if (frame instanceof ArrayBuffer) {
        return frame;
    }

    if (
        frame.byteOffset === 0 &&
        frame.byteLength === frame.buffer.byteLength
    ) {
        return frame.buffer as ArrayBuffer;
    }

    return frame as unknown as ArrayBuffer;
};

const toOwnedArrayBuffer = (frame: ArrayBuffer | Uint8Array): ArrayBuffer => {
    if (frame instanceof ArrayBuffer) {
        return frame;
    }

    if (
        frame.byteOffset === 0 &&
        frame.byteLength === frame.buffer.byteLength
    ) {
        return frame.buffer as ArrayBuffer;
    }

    return frame.buffer.slice(
        frame.byteOffset,
        frame.byteOffset + frame.byteLength,
    ) as ArrayBuffer;
};

export default {
    toMutableBytes,
    toUint8Array,
    toArrayBuffer,
    toOwnedArrayBuffer,
};
