import type { Store, Word } from "../shared/types.ts";

/** Sample words for trying the app in development: open http://127.0.0.1:5173/#demo */
export function demoStore(): Store {
  const at = "2026-12-19T10:00:00Z";
  const mk = (o: Partial<Word> & Pick<Word, "id" | "headword" | "definition" | "url">): Word => ({
    grammar: [], examples: [], polish: [], listId: "list-1", addedAt: at, updatedAt: at, reviews: [], ...o,
  });
  const words = [
    mk({
      id: "ID_00026820_01", headword: "reluctant", pos: "adjective", level: "C1",
      uk: { ipa: "rɪˈlʌk.tənt", audio: "https://dictionary.cambridge.org/media/english/uk_pron/u/ukr/ukrel/ukrelen024.mp3" },
      us: { ipa: "rɪˈlʌk.tənt", audio: "https://dictionary.cambridge.org/media/english/us_pron/r/rel/reluc/reluctant.mp3" },
      definition: "not willing to do something and therefore slow to do it",
      grammar: ["+ to infinitive", "reluctant to"],
      examples: ["I was having such a good time I was reluctant to leave.", "Many parents feel reluctant to talk openly with their children."],
      polish: ["niechętny"], url: "https://dictionary.cambridge.org/dictionary/english/reluctant",
    }),
    mk({
      id: "ID_00018996_01", headword: "look", pos: "verb", guideword: "SEE", level: "A1",
      uk: { ipa: "lʊk", audio: "https://dictionary.cambridge.org/media/english/uk_pron/u/ukl/uklon/uklonel018.mp3" },
      definition: "to direct your eyes in order to see", grammar: ["intransitive", "look at", "look up"],
      examples: ["They looked at the picture and laughed."], myPolish: "patrzeć",
      ai: {
        examples: ["Look carefully before you cross the road."],
        collocations: [
          { phrase: "look closely", example: "If you look closely, you can see the crack.", polish: "przyjrzeć się" },
          { phrase: "look away", example: "She looked away, embarrassed.", polish: "odwrócić wzrok" },
        ],
        tone: { formality: 0.05, attitude: 0.02 },
        prepositions: ["look at something", "look out of the window"],
        nuance: "Neutral and very common. 'Look' is deliberate; 'see' is what reaches your eyes.",
        polish: ["patrzeć", "spojrzeć", "popatrzeć"],
        polishNote: "'Patrzeć' is ongoing, 'spojrzeć' a single glance. Polish 'patrzeć na' takes 'na', English uses 'look at'.",
        generatedAt: at,
      },
      url: "https://dictionary.cambridge.org/dictionary/english/look",
    }),
    mk({
      id: "demo-3", headword: "ubiquitous", pos: "adjective", level: "C2", definition: "seeming to be everywhere",
      examples: ["Leather is very much in fashion this season, as is the ubiquitous denim."],
      url: "https://dictionary.cambridge.org/dictionary/english/ubiquitous", learntAt: at,
    }),
    mk({ id: "demo-4", headword: "nosy", pos: "adjective", definition: "too interested in what other people are doing", labels: ["disapproving"], url: "https://dictionary.cambridge.org/dictionary/english/nosy" }),
    mk({ id: "demo-5", headword: "commence", pos: "verb", definition: "to begin something", labels: ["formal"], myTone: { formality: 0.85, attitude: 0 }, url: "https://dictionary.cambridge.org/dictionary/english/commence" }),
    mk({ id: "demo-6", headword: "bastard", pos: "noun", definition: "an unpleasant person", labels: ["offensive"], myTone: { formality: -0.7, attitude: -0.8 }, url: "https://dictionary.cambridge.org/dictionary/english/bastard" }),
    mk({ id: "demo-7", headword: "diligent", pos: "adjective", definition: "careful and using a lot of effort", labels: ["approving"], myTone: { formality: 0.45, attitude: 0.45 }, url: "https://dictionary.cambridge.org/dictionary/english/diligent" }),
  ];
  return { version: 1, updatedAt: at, lists: [{ id: "list-1", name: "List 1", createdAt: at }], words: Object.fromEntries(words.map((w) => [w.id, w])) };
}
