import { describe, expect, it } from "vitest";

import { guessModelCapability } from "@/lib/model-capability";

describe("guessModelCapability", () => {
    it("classifies MiniMax H3 variants as video", () => {
        expect(guessModelCapability("minimax H3")).toBe("video");
        expect(guessModelCapability("minimax-H3-self")).toBe("video");
        expect(guessModelCapability("minimax_h3")).toBe("video");
    });

    it("keeps text and image models correctly classified", () => {
        expect(guessModelCapability("gpt-5.5")).toBe("text");
        expect(guessModelCapability("gpt-image-2")).toBe("image");
        expect(guessModelCapability("gemini-nano-banana")).toBe("image");
    });
});
