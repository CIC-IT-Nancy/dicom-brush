import DataUtils from './DataUtils';
import DicomUtils, { PIXEL_DATA } from './DicomUtils';
import ImageReader from './ImageReader';

import type { ImageInfo, ProcessRedaction } from '../types';
import type { DicomDict } from '../types/@types/dcmjs';

export interface OverlayInfo {
    group: string;
    rows: number;
    columns: number;
    originRow: number;
    originColumn: number;
    numberOfFrames: number;
    frameOrigin: number;
    data?: Uint8Array;
    dataVR?: 'OB' | 'OW';
    embeddedBitPosition?: number;
}

class ImageOverlayBrush {
    private readonly dicomDict: DicomDict;
    private readonly imageInfo: ImageInfo;
    private readonly redactions: ProcessRedaction[];

    private locked: boolean;

    public constructor(
        dicomDict: DicomDict,
        imageInfo: ImageInfo,
        redactions?: ProcessRedaction | ProcessRedaction[],
    ) {
        this.locked = false;
        this.dicomDict = dicomDict;
        this.imageInfo = imageInfo;
        this.redactions = [];
        if (redactions) {
            this.addRedactionArea(redactions);
        }
    }

    public static removeOverlays(
        dicomDict: DicomDict,
        imageInfo?: ImageInfo,
    ): DicomDict {
        const overlayBrush = new ImageOverlayBrush(
            dicomDict,
            imageInfo ?? ImageReader.readImageInfo(dicomDict),
        );

        const groups = overlayBrush._getOverlayGroups();
        if (groups.length === 0) {
            return dicomDict;
        }

        const overlays = overlayBrush._readOverlayInfos();
        const embeddedOverlays = overlays.filter(
            (overlay) => overlay.embeddedBitPosition !== undefined,
        );

        if (embeddedOverlays.length > 0) {
            const pixelData = overlayBrush._getPixelDataBytes();
            overlayBrush._validateEmbeddedOverlays(overlays, pixelData);
            overlayBrush._clearEmbeddedOverlayBits(overlays, pixelData);
        }

        overlayBrush._removeOverlayGroups();
        return dicomDict;
    }

    public addRedactionArea(
        redactions: ProcessRedaction | ProcessRedaction[],
    ): void {
        if (this.locked) {
            throw new Error('Redaction already applied');
        }

        if (Array.isArray(redactions)) {
            this.redactions.push(...redactions);
            return;
        }

        this.redactions.push(redactions);
    }

    public apply() {
        if (this.locked) {
            throw new Error('Redaction already applied');
        }
        this.locked = true;

        const overlays = this._readOverlayInfos();
        for (const overlay of overlays) {
            if (!overlay.data || !overlay.dataVR) {
                continue;
            }

            for (
                let overlayFrame = 0;
                overlayFrame < overlay.numberOfFrames;
                overlayFrame++
            ) {
                for (let overlayY = 0; overlayY < overlay.rows; overlayY++) {
                    const imageY = overlay.originRow - 1 + overlayY;
                    if (imageY < 0 || imageY >= this.imageInfo.rows) {
                        continue;
                    }

                    for (
                        let overlayX = 0;
                        overlayX < overlay.columns;
                        overlayX++
                    ) {
                        const imageX = overlay.originColumn - 1 + overlayX;
                        if (imageX < 0 || imageX >= this.imageInfo.columns) {
                            continue;
                        }

                        if (
                            !this.redactions.some(
                                ({ minX, maxX, minY, maxY }) =>
                                    imageX >= minX &&
                                    imageX <= maxX &&
                                    imageY >= minY &&
                                    imageY <= maxY,
                            )
                        ) {
                            continue;
                        }

                        const bitIndex =
                            overlayFrame * overlay.rows * overlay.columns +
                            overlayY * overlay.columns +
                            overlayX;
                        const byteIndex = this._getOverlayByteIndex(
                            bitIndex,
                            overlay.dataVR,
                        );
                        overlay.data[byteIndex] &= ~(1 << (bitIndex & 7));
                    }
                }
            }
        }
    }

    private _readOverlayOrigin(tag: string) {
        const values = this.dicomDict.dict[tag]?.Value;
        const origin =
            values?.length === 1 && Array.isArray(values[0])
                ? values[0]
                : values;

        if (
            !origin ||
            origin.length !== 2 ||
            origin.some(
                (value) =>
                    typeof value !== 'number' || !Number.isSafeInteger(value),
            )
        ) {
            throw new Error(`Invalid overlay origin ${tag}.`);
        }

        return {
            originRow: origin[0] as number,
            originColumn: origin[1] as number,
        };
    }

    private _getOverlayGroups(): string[] {
        const groups: string[] = [];

        for (let group = 0x6000; group <= 0x601e; group += 2) {
            const groupString = group
                .toString(16)
                .toUpperCase()
                .padStart(4, '0');
            if (
                Object.keys(this.dicomDict.dict).some((tag) =>
                    tag.startsWith(groupString),
                )
            ) {
                groups.push(groupString);
            }
        }

        return groups;
    }

    private _getPixelDataBytes(): Uint8Array {
        const value = this.dicomDict.dict[PIXEL_DATA]?.Value?.[0];
        if (value === undefined) {
            throw new Error('PixelData not found for embedded overlay.');
        }

        return DataUtils.toMutableBytes(value);
    }

    private _readOverlayInfos(): OverlayInfo[] {
        const overlays: OverlayInfo[] = [];

        for (const group of this._getOverlayGroups()) {
            const dataTag = `${group}3000`;
            const dataElement = this.dicomDict.dict[dataTag];
            const bitsAllocatedTag = `${group}0100`;
            const bitPositionTag = `${group}0102`;
            const hasEmbeddedMetadata =
                this.dicomDict.dict[bitsAllocatedTag] !== undefined ||
                this.dicomDict.dict[bitPositionTag] !== undefined;

            if (!dataElement && !hasEmbeddedMetadata) {
                continue;
            }

            const rows = DicomUtils.readNumberValue(
                this.dicomDict.dict,
                `${group}0010`,
            );
            const columns = DicomUtils.readNumberValue(
                this.dicomDict.dict,
                `${group}0011`,
            );
            const numberOfFrames = DicomUtils.readNumberValue(
                this.dicomDict.dict,
                `${group}0015`,
                1,
            );
            const { originRow, originColumn } = this._readOverlayOrigin(
                `${group}0050`,
            );
            const frameOrigin = DicomUtils.readNumberValue(
                this.dicomDict.dict,
                `${group}0051`,
                1,
            );

            if (
                rows === null ||
                columns === null ||
                numberOfFrames === null ||
                frameOrigin === null
            ) {
                throw new Error(
                    `Invalid overlay dimensions in group ${group}.`,
                    {
                        cause: {
                            rows,
                            columns,
                            numberOfFrames,
                            frameOrigin,
                        },
                    },
                );
            }

            if (
                rows <= 0 ||
                columns <= 0 ||
                numberOfFrames <= 0 ||
                frameOrigin <= 0 ||
                !Number.isSafeInteger(rows * columns * numberOfFrames)
            ) {
                throw new Error(
                    `Invalid overlay dimensions in group ${group}.`,
                );
            }

            if (
                this.imageInfo &&
                frameOrigin + numberOfFrames - 1 > this.imageInfo.numberOfFrames
            ) {
                throw new Error(
                    `Overlay frames exceed image frames in ${group}.`,
                );
            }

            const overlay: OverlayInfo = {
                group,
                rows,
                columns,
                originRow,
                originColumn,
                numberOfFrames,
                frameOrigin,
            };

            if (dataElement) {
                const value = dataElement.Value?.[0];
                if (dataElement.Value?.length !== 1 || value === undefined) {
                    throw new Error(`Invalid overlay data in group ${group}.`);
                }

                const data = DataUtils.toMutableBytes(value);
                const bitCount = rows * columns * numberOfFrames;
                const byteCount = Math.ceil(bitCount / 8);
                const paddedByteCount = byteCount + (byteCount % 2);
                if (data.byteLength !== paddedByteCount) {
                    throw new Error(
                        `Invalid overlay data length in group ${group}.`,
                    );
                }

                const dataVR = dataElement.vr.toUpperCase();
                if (dataVR !== 'OB' && dataVR !== 'OW' && dataVR !== 'OX') {
                    throw new Error(
                        `Invalid overlay data VR in group ${group}.`,
                    );
                }

                overlay.data = data;
                overlay.dataVR = dataVR === 'OB' ? 'OB' : 'OW';
            } else {
                const bitsAllocated = DicomUtils.readNumberValue(
                    this.dicomDict.dict,
                    bitsAllocatedTag,
                );
                const embeddedBitPosition = DicomUtils.readNumberValue(
                    this.dicomDict.dict,
                    bitPositionTag,
                );

                if (bitsAllocated === null || embeddedBitPosition === null) {
                    throw new Error(
                        `Invalid embedded overlay metadata in ${group}.`,
                        {
                            cause: {
                                bitsAllocated,
                                embeddedBitPosition,
                            },
                        },
                    );
                }

                if (bitsAllocated !== 1 || embeddedBitPosition < 0) {
                    throw new Error(
                        `Invalid embedded overlay metadata in ${group}.`,
                    );
                }
                if (
                    this.imageInfo &&
                    embeddedBitPosition >= this.imageInfo.bitsAllocated
                ) {
                    throw new Error(
                        `Embedded overlay bit exceeds PixelData in ${group}.`,
                    );
                }
                overlay.embeddedBitPosition = embeddedBitPosition;
            }

            overlays.push(overlay);
        }

        return overlays;
    }

    private _validateEmbeddedOverlays(
        overlays: OverlayInfo[],
        pixelData: Uint8Array,
    ): void {
        const bytesPerSample = this.imageInfo.bitsAllocated / 8;
        const pixelCount =
            this.imageInfo.rows *
            this.imageInfo.columns *
            this.imageInfo.numberOfFrames;
        const expectedLength = pixelCount * bytesPerSample;
        const paddedLength = expectedLength + (expectedLength % 2);

        if (
            !ImageReader.isNativeTransferSyntax(
                this.imageInfo.transferSyntaxUID,
            ) ||
            ![8, 16, 32].includes(this.imageInfo.bitsAllocated) ||
            this.imageInfo.samplesPerPixel !== 1 ||
            !Number.isSafeInteger(expectedLength) ||
            pixelData.byteLength !== paddedLength
        ) {
            throw new Error(
                'Cannot safely remove embedded overlays from PixelData.',
            );
        }

        for (const overlay of overlays) {
            if (overlay.embeddedBitPosition === undefined) {
                continue;
            }

            if (
                overlay.embeddedBitPosition >= this.imageInfo.bitsAllocated ||
                overlay.frameOrigin + overlay.numberOfFrames - 1 >
                    this.imageInfo.numberOfFrames
            ) {
                throw new Error(
                    `Cannot safely remove embedded overlay ${overlay.group}.`,
                );
            }
        }
    }

    private _clearEmbeddedOverlayBits(
        overlays: OverlayInfo[],
        pixelData: Uint8Array,
    ): void {
        const bytesPerSample = this.imageInfo.bitsAllocated / 8;
        const bigEndian = DicomUtils.isBigEndian(
            this.imageInfo.transferSyntaxUID,
        );

        for (const overlay of overlays) {
            const bitPosition = overlay.embeddedBitPosition;
            if (bitPosition === undefined) {
                continue;
            }

            for (
                let overlayFrame = 0;
                overlayFrame < overlay.numberOfFrames;
                overlayFrame++
            ) {
                const imageFrame = overlay.frameOrigin - 1 + overlayFrame;
                for (let overlayY = 0; overlayY < overlay.rows; overlayY++) {
                    const imageY = overlay.originRow - 1 + overlayY;
                    if (imageY < 0 || imageY >= this.imageInfo.rows) {
                        continue;
                    }

                    for (
                        let overlayX = 0;
                        overlayX < overlay.columns;
                        overlayX++
                    ) {
                        const imageX = overlay.originColumn - 1 + overlayX;
                        if (imageX < 0 || imageX >= this.imageInfo.columns) {
                            continue;
                        }

                        const pixelIndex =
                            imageFrame *
                                this.imageInfo.rows *
                                this.imageInfo.columns +
                            imageY * this.imageInfo.columns +
                            imageX;
                        const byteIndex =
                            pixelIndex * bytesPerSample +
                            (bigEndian
                                ? bytesPerSample - 1 - (bitPosition >> 3)
                                : bitPosition >> 3);
                        pixelData[byteIndex] &= ~(1 << (bitPosition & 7));
                    }
                }
            }
        }
    }

    private _removeOverlayGroups(): void {
        for (const group of this._getOverlayGroups()) {
            for (const tag of Object.keys(this.dicomDict.dict)) {
                if (tag.startsWith(group)) {
                    delete this.dicomDict.dict[tag];
                }
            }
        }
    }

    private _getOverlayByteIndex(bitIndex: number, vr: 'OB' | 'OW'): number {
        if (
            vr === 'OB' ||
            !DicomUtils.isBigEndian(this.imageInfo.transferSyntaxUID)
        ) {
            return bitIndex >> 3;
        }

        return (bitIndex >> 4) * 2 + (1 - ((bitIndex >> 3) & 1));
    }
}

export default ImageOverlayBrush;
