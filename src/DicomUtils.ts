// noinspection ES6PreferShortImport
import type { DicomDict, Dict } from '../types/@types/dcmjs';

export const IMPLICIT_VR_LITTLE_ENDIAN = '1.2.840.10008.1.2';
export const EXPLICIT_VR_LITTLE_ENDIAN = '1.2.840.10008.1.2.1';
export const DEFLATED_EXPLICIT_VR_LITTLE_ENDIAN = '1.2.840.10008.1.2.1.99';
export const EXPLICIT_VR_BIG_ENDIAN = '1.2.840.10008.1.2.2';

export const TRANSFER_SYNTAX_UID = '00020010';
export const ROWS = '00280010';
export const COLUMNS = '00280011';
export const BITS_ALLOCATED = '00280100';
export const BITS_STORED = '00280101';
export const HIGH_BIT = '00280102';
export const SAMPLES_PER_PIXEL = '00280002';
export const PIXEL_REPRESENTATION = '00280103';
export const NUMBER_OF_FRAMES = '00280008';
export const PHOTOMETRIC_INTERPRETATION = '00280004';
export const PLANAR_CONFIGURATION = '00280006';

export const FLOAT_PIXEL_DATA = '7FE00008';
export const PIXEL_DATA = '7FE00010';

const readStringValue = (
    dict: Dict,
    address: string,
    defaultValue?: string,
): string | null => {
    const valueElement = dict[address]?.Value?.[0];

    if (typeof valueElement !== 'string') {
        return defaultValue !== undefined ? defaultValue : null;
    }

    return valueElement;
};

const readNumberValue = (
    dict: Dict,
    tag: string,
    defaultValue?: number,
): number | null => {
    const value = dict[tag]?.Value?.[0];
    const number = typeof value === 'string' ? Number(value) : value;

    if (
        number === undefined &&
        dict[tag] === undefined &&
        defaultValue !== undefined
    ) {
        return defaultValue;
    }

    if (typeof number !== 'number' || !Number.isSafeInteger(number)) {
        return null;
    }

    return number;
};

/**
 * Determines whether the native byte order for the provided transfer syntax UID
 * is little-endian or big-endian.
 *
 * @param transferSyntaxUID The UID of the transfer syntax to check.
 * @return Returns `true` if the transfer syntax is little-endian, `false` if it is big-endian.
 * @throws Throws an error if the provided transfer syntax UID is unknown.
 */
const isNativeLittleOrBigEndian = (transferSyntaxUID: string): boolean => {
    if (
        transferSyntaxUID === IMPLICIT_VR_LITTLE_ENDIAN ||
        transferSyntaxUID === EXPLICIT_VR_LITTLE_ENDIAN ||
        transferSyntaxUID === DEFLATED_EXPLICIT_VR_LITTLE_ENDIAN
    ) {
        return true;
    }

    if (transferSyntaxUID === EXPLICIT_VR_BIG_ENDIAN) {
        return false;
    }

    throw new Error(`Unknown transfer syntax UID: ${transferSyntaxUID}`);
};

const isBigEndian = (transferSyntaxUID: string): boolean => {
    return transferSyntaxUID === EXPLICIT_VR_BIG_ENDIAN;
};

export default {
    readStringValue,
    readNumberValue,
    isBigEndian,
    isNativeLittleOrBigEndian,
};
