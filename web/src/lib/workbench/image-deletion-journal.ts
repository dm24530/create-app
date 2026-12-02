import { canvasStorageScope } from "@/lib/canvas-storage-scope";

export type ImageDeletionOriginal = {
    imageId: string;
    storageKey?: string;
    localPath?: string;
};

export type ImageDeletionJournal = {
    imageIds: string[];
    logIds: string[];
    originals: ImageDeletionOriginal[];
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STORAGE_PREFIX = "infinite-canvas:image-deletion-journal:v1";

function defaultStorage(): StorageLike | null {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

function uniqueStrings(values: unknown): string[] {
    if (!Array.isArray(values)) return [];
    return [
        ...new Set(
            values
                .filter((value): value is string => typeof value === "string")
                .map((value) => value.trim())
                .filter(Boolean),
        ),
    ];
}

function normalizeOriginals(values: unknown): ImageDeletionOriginal[] {
    if (!Array.isArray(values)) return [];
    const byImageId = new Map<string, ImageDeletionOriginal>();
    for (const value of values) {
        if (!value || typeof value !== "object") continue;
        const record = value as Record<string, unknown>;
        const imageId = typeof record.imageId === "string" ? record.imageId.trim() : "";
        const storageKey = typeof record.storageKey === "string" ? record.storageKey.trim() : "";
        const localPath = typeof record.localPath === "string" ? record.localPath.trim() : "";
        if (!imageId || (!storageKey && !localPath)) continue;
        const previous = byImageId.get(imageId);
        byImageId.set(imageId, {
            imageId,
            ...(previous?.storageKey ? { storageKey: previous.storageKey } : {}),
            ...(previous?.localPath ? { localPath: previous.localPath } : {}),
            ...(storageKey ? { storageKey } : {}),
            ...(localPath ? { localPath } : {}),
        });
    }
    return [...byImageId.values()];
}

export function emptyImageDeletionJournal(): ImageDeletionJournal {
    return { imageIds: [], logIds: [], originals: [] };
}

export function imageDeletionJournalStorageKey(scope = canvasStorageScope) {
    return `${STORAGE_PREFIX}:${scope}`;
}

export function readImageDeletionJournal(storage = defaultStorage()): ImageDeletionJournal {
    if (!storage) return emptyImageDeletionJournal();
    try {
        const raw = storage.getItem(imageDeletionJournalStorageKey());
        if (!raw) return emptyImageDeletionJournal();
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const originals = normalizeOriginals(parsed?.originals);
        return {
            imageIds: uniqueStrings([...uniqueStrings(parsed?.imageIds), ...originals.map((item) => item.imageId)]),
            logIds: uniqueStrings(parsed?.logIds),
            originals,
        };
    } catch {
        return emptyImageDeletionJournal();
    }
}

export function writeImageDeletionJournal(journal: ImageDeletionJournal, storage = defaultStorage()): boolean {
    if (!storage) return false;
    try {
        if (!hasImageDeletionJournalEntries(journal)) {
            storage.removeItem(imageDeletionJournalStorageKey());
        } else {
            storage.setItem(imageDeletionJournalStorageKey(), JSON.stringify(journal));
        }
        return true;
    } catch {
        return false;
    }
}

export function addImageDeletion(journal: ImageDeletionJournal, imageId: string, original?: Omit<ImageDeletionOriginal, "imageId">): ImageDeletionJournal {
    const normalizedImageId = imageId.trim();
    if (!normalizedImageId) return journal;
    const imageIds = journal.imageIds.includes(normalizedImageId) ? journal.imageIds : [...journal.imageIds, normalizedImageId];
    const storageKey = original?.storageKey?.trim() || "";
    const localPath = original?.localPath?.trim() || "";
    if (!storageKey && !localPath) return imageIds === journal.imageIds ? journal : { ...journal, imageIds };

    const existing = journal.originals.find((item) => item.imageId === normalizedImageId);
    const nextOriginal: ImageDeletionOriginal = {
        imageId: normalizedImageId,
        ...(existing?.storageKey ? { storageKey: existing.storageKey } : {}),
        ...(existing?.localPath ? { localPath: existing.localPath } : {}),
        ...(storageKey ? { storageKey } : {}),
        ...(localPath ? { localPath } : {}),
    };
    const originals = existing ? journal.originals.map((item) => (item.imageId === normalizedImageId ? nextOriginal : item)) : [...journal.originals, nextOriginal];
    return { ...journal, imageIds, originals };
}

export function addLogDeletions(journal: ImageDeletionJournal, logIds: Iterable<string>): ImageDeletionJournal {
    const ids = new Set(journal.logIds);
    for (const id of logIds) {
        const normalized = id.trim();
        if (normalized) ids.add(normalized);
    }
    if (ids.size === journal.logIds.length) return journal;
    return { ...journal, logIds: [...ids] };
}

export function clearImageDeletionJournalEntries(journal: ImageDeletionJournal, applied: Pick<ImageDeletionJournal, "imageIds" | "logIds" | "originals">): ImageDeletionJournal {
    const appliedImageIds = new Set([...applied.imageIds, ...applied.originals.map((item) => item.imageId)]);
    const appliedLogIds = new Set(applied.logIds);
    return {
        imageIds: journal.imageIds.filter((id) => !appliedImageIds.has(id)),
        logIds: journal.logIds.filter((id) => !appliedLogIds.has(id)),
        originals: journal.originals.filter((item) => !appliedImageIds.has(item.imageId)),
    };
}

export function hasImageDeletionJournalEntries(journal: ImageDeletionJournal): boolean {
    return journal.imageIds.length > 0 || journal.logIds.length > 0 || journal.originals.length > 0;
}
