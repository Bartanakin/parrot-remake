import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { ATTITUDE_RANGES, FORMALITY_RANGES } from "../shared/tone.ts";
import { tr } from "../shared/i18n.ts";
import { cleanSimilar } from "../shared/similar.ts";
import type { AiContext, Word } from "../shared/types.ts";

/** "More context" from Claude. Loaded only when first used. */
import { getApiKey } from "./apikey.ts";


const ContextSchema = z.object({
  examples: z.array(z.string()).describe("4-6 natural sentences using this exact meaning, varied registers"),
  collocations: z
    .array(
      z.object({
        phrase: z.string(),
        example: z.string(),
        polish: z.string().describe("How a Polish speaker would naturally say this collocation in Polish"),
      }),
    )
    .describe("5-8 frequent, natural collocations for this meaning, each with a short example and its Polish rendering"),
  prepositions: z.array(z.string()).describe("Prepositions or grammar patterns it typically takes, e.g. 'reluctant to + verb'"),
  nuance: z.string().describe("2-4 sentences in English: register, connotation, common learner mistakes, close synonyms and how they differ"),
  polish: z.array(z.string()).describe("2-5 natural Polish equivalents for this meaning, best first"),
  polishNote: z
    .string()
    .describe("1-3 sentences in English: how those Polish equivalents differ, and any trap for Polish speakers (false friends, different prepositions or grammar)"),
  tone: z
    .object({
      formality: z
        .number()
        .describe(
          `Shown as a label: ${FORMALITY_RANGES}. Stay inside the range of the label you mean. ` +
            "-1 to 1. -0.8 vulgar; -0.4 informal, unsuitable for formal writing; 0 casual, everyday, like most phrasal verbs ('keep on'); 0.4 standard, slightly stilted in casual talk ('continue'); 0.8 formal or specialised, as in court. Use values in between when they fit better",
        ),
      attitude: z
        .number()
        .describe(`Shown as a label: ${ATTITUDE_RANGES}. Stay inside the range of the label you mean. ` + "-1 to 1: what the word itself conveys about its subject. -0.8 offensive; -0.4 disapproving; 0 neutral; 0.4 approving; 0.8 admiring, strong praise. Most words are near 0"),
    })
    .describe("Where this exact meaning sits on two scales. Must agree with Cambridge's usage labels when given"),
  similar: z
    .array(
      z.object({
        word: z.string(),
        formality: z.number().describe("Same scale as tone.formality"),
        attitude: z.number().describe("Same scale as tone.attitude"),
        note: z.string().describe("At most 12 words in English: how it differs from the given word"),
      }),
    )
    .describe(
      "0-5 words or phrases with this exact meaning, in real use today, but at a different place on the two scales, e.g. for 'trifle with': 'toy with', 'mess with'. Vulgar ones are fine. Leave out any word whose meaning or place you doubt: fewer certain ones are better, and an empty list is a good answer",
    ),
});

const SYSTEM = `You help an advanced Polish learner of English understand vocabulary deeply.
Cambridge Dictionary is the source of truth for meaning: explain only the meaning given, not other senses of the word.
Prefer collocations and examples a native speaker would actually use. Polish must sound natural to a native Polish speaker, not word-for-word. Keep it concise.`;

export class AiError extends Error {}

export async function moreContext(word: Word): Promise<AiContext> {
  const apiKey = getApiKey();
  if (!apiKey) throw new AiError(tr("Add your Anthropic API key in Settings first."));
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const entry = [
    `Word: ${word.headword}${word.pos ? ` (${word.pos})` : ""}`,
    word.guideword && `Guideword: ${word.guideword}`,
    `Cambridge definition: ${word.definition}`,
    word.grammar.length && `Grammar: ${word.grammar.join("; ")}`,
    word.labels?.length && `Cambridge usage labels: ${word.labels.join(", ")}`,
    word.examples.length && `Cambridge examples:\n${word.examples.map((e) => `- ${e}`).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      messages: [{ role: "user", content: entry }],
      output_config: { effort: "medium", format: betaZodOutputFormat(ContextSchema) },
      // If a safety check declines, the API retries on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (response.stop_reason === "refusal") throw new AiError(tr("Claude declined this request."));
    if (!response.parsed_output) throw new AiError(tr("Claude's answer was cut short. Try again."));
    return { ...response.parsed_output, similar: cleanSimilar(response.parsed_output.similar, word.headword), generatedAt: new Date().toISOString() };
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new AiError(tr("Your Anthropic API key was rejected. Check it in Settings."));
    if (e instanceof Anthropic.RateLimitError) throw new AiError(tr("Too many requests right now. Wait a moment and try again."));
    if (e instanceof Anthropic.APIError) throw new AiError(tr("Claude API error {status}: {message}", { status: e.status ?? "", message: e.message }));
    throw new AiError(tr("Could not reach Claude: {message}", { message: (e as Error).message }));
  }
}
