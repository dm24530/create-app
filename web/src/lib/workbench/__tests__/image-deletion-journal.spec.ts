import { beforeEach, describe, expect, it } from "vitest";

import {
    addImageDeletion,
    addLogDeletions,
    clearImageDeletionJournalEntries,
    emptyImageDeletionJournal,
    hasImageDeletionJournalEntries,
    imageDeletionJournalStorageKey,
    readImageDeletionJournal,
    writeImageDeletionJournal,
} from "../image-deletion-journal";

describe("image deletion journal", () => {
    beforeEach(() => localStorage.clear());

    it("deduplicates image and log tombstones and merges original deletion data", () => {
        let journal = emptyImageDeletionJournal();
        journal = addImageDeletion(journal, "image-1", { storageKey: "image:1" });
        journal = addImageDeletion(journal, "image-1", { localPath: "C:\\images\\1.png" });
        journal = addLogDeletions(journal, ["log-1", "log-1", "log-2"]);

        expect(journal.imageIds).toEqual(["image-1"]);
        expect(journal.logIds).toEqual(["log-1", "log-2"]);
        expect(journal.originals).toEqual([{ imageId: "image-1", storageKey: "image:1", localPath: "C:\\images\\1.png" }]);
    });

    it("clears only entries whose cleanup completed and keeps newer tombstones", () => {
        const first = addLogDeletions(addImageDeletion(emptyImageDeletionJournal(), "image-1", { storageKey: "image:1" }), ["log-1"]);
        const withNewerEntry = addImageDeletion(addLogDeletions(first, ["log-2"]), "image-2", { localPath: "C:\\images\\2.png" });

        const remaining = clearImageDeletionJournalEntries(withNewerEntry, first);

        expect(remaining.imageIds).toEqual(["image-2"]);
        expect(remaining.logIds).toEqual(["log-2"]);
        expect(remaining.originals).toEqual([{ imageId: "image-2", localPath: "C:\\images\\2.png" }]);
    });

    it("persists to a scoped localStorage key and removes the key when empty", () => {
        const journal = addLogDeletions(addImageDeletion(emptyImageDeletionJournal(), "image-1", { storageKey: "image:1" }), ["log-1"]);

        expect(writeImageDeletionJournal(journal)).toBe(true);
        expect(readImageDeletionJournal()).toEqual(journal);

        expect(writeImageDeletionJournal(emptyImageDeletionJournal())).toBe(true);
        expect(localStorage.getItem(imageDeletionJournalStorageKey())).toBeNull();
    });

    it("reports persistence failure when localStorage cannot be written", () => {
        const failingStorage = {
            getItem: () => null,
            setItem: () => {
                throw new Error("quota exceeded");
            },
            removeItem: () => undefined,
        } as unknown as Storage;

        expect(writeImageDeletionJournal(addLogDeletions(emptyImageDeletionJournal(), ["log-1"]), failingStorage)).toBe(false);
    });
    it("reconstructs image tombstones from legacy original cleanup entries", () => {
        localStorage.setItem(
            imageDeletionJournalStorageKey(),
            JSON.stringify({
                originals: [{ imageId: "image-legacy", storageKey: "image:legacy" }],
            }),
        );

        const journal = readImageDeletionJournal();

        expect(journal.imageIds).toEqual(["image-legacy"]);
        expect(journal.originals).toEqual([{ imageId: "image-legacy", storageKey: "image:legacy" }]);
    });
    it("ignores malformed journal data and reports whether entries exist", () => {
        localStorage.setItem(imageDeletionJournalStorageKey(), "{bad json");

        const journal = readImageDeletionJournal();

        expect(journal).toEqual(emptyImageDeletionJournal());
        expect(hasImageDeletionJournalEntries(journal)).toBe(false);
        expect(hasImageDeletionJournalEntries(addLogDeletions(journal, ["log-1"]))).toBe(true);
    });
});
