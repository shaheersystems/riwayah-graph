/**
 * SYNTHETIC DEVELOPMENT DATA. Every hadith, narrator and chain here is invented placeholder
 * content for local development and tests. None of it is a real or verified scholarly record.
 */
import type { AliasType, ResolutionStatus } from "../schema/index.js";
import type { NewDataSource, NewHadith, NewNarrator } from "../types.js";

export const FIXTURE_SOURCE = {
  name: "[FIXTURE] Development sample data",
  version: "1",
  license: "Not applicable (synthetic data)",
  attribution: "Synthetic riwayah-graph development fixture. Not a scholarly source.",
  importMetadata: { fixture: true, synthetic: true, verified: false },
} satisfies NewDataSource;

export type NarratorKey =
  | "fixture-narrator-a"
  | "fixture-narrator-b"
  | "fixture-narrator-c"
  | "fixture-narrator-homonym-1"
  | "fixture-narrator-homonym-2";

type FixtureNarrator = Omit<NewNarrator, "sourceId" | "sourceRecordId"> & {
  key: NarratorKey;
  aliases: { alias: string; normalizedAlias: string; aliasType: AliasType }[];
};

export const FIXTURE_NARRATORS: FixtureNarrator[] = [
  {
    key: "fixture-narrator-a",
    canonicalName: "[FIXTURE] Narrator A",
    arabicName: "راوٍ تجريبي أ",
    normalizedArabicName: "راو تجريبي ا",
    aliases: [
      { alias: "أبو تجربة", normalizedAlias: "ابو تجربه", aliasType: "kunya" },
      { alias: "التجريبي", normalizedAlias: "التجريبي", aliasType: "laqab" },
    ],
  },
  {
    key: "fixture-narrator-b",
    canonicalName: "[FIXTURE] Narrator B",
    arabicName: "راوٍ تجريبي ب",
    normalizedArabicName: "راو تجريبي ب",
    aliases: [],
  },
  {
    key: "fixture-narrator-c",
    canonicalName: "[FIXTURE] Narrator C",
    arabicName: "راوٍ تجريبي ج",
    normalizedArabicName: "راو تجريبي ج",
    aliases: [],
  },
  // Two distinct individuals with identical names, so the shared mention stays ambiguous.
  {
    key: "fixture-narrator-homonym-1",
    canonicalName: "[FIXTURE] Shared Name",
    arabicName: "اسم مشترك",
    normalizedArabicName: "اسم مشترك",
    birthYear: 10,
    deathYear: 70,
    aliases: [],
  },
  {
    key: "fixture-narrator-homonym-2",
    canonicalName: "[FIXTURE] Shared Name",
    arabicName: "اسم مشترك",
    normalizedArabicName: "اسم مشترك",
    birthYear: 90,
    deathYear: 150,
    aliases: [],
  },
];

type FixtureHadith = Pick<NewHadith, "sourceHadithId" | "arabicText" | "originalEnglishText"> & {
  translatedText: string;
};

export const FIXTURE_HADITHS: FixtureHadith[] = [
  {
    sourceHadithId: "fixture-hadith-1",
    arabicText: "نص تجريبي أول لأغراض التطوير فقط وليس حديثًا",
    originalEnglishText: "[FIXTURE] First placeholder text for development. Not a hadith.",
    translatedText: "[FIXTURE] First placeholder translation. Not a hadith.",
  },
  {
    sourceHadithId: "fixture-hadith-2",
    arabicText: "نص تجريبي ثانٍ لأغراض التطوير فقط وليس حديثًا",
    originalEnglishText: "[FIXTURE] Second placeholder text for development. Not a hadith.",
    translatedText: "[FIXTURE] Second placeholder translation. Not a hadith.",
  },
];

type FixtureMention = {
  originalName: string;
  originalNameArabic: string;
  transmissionTerm: string;
  resolutionStatus: ResolutionStatus;
  narrator?: NarratorKey;
  candidates?: { narrator: NarratorKey; matchingScore: number; matchingReasons: string[] }[];
};

type FixtureChain = {
  sourceHadithId: string;
  sourceChainId: string;
  originalChainText: string;
  mentions: FixtureMention[];
};

const mentionA: FixtureMention = {
  originalName: "[FIXTURE] Narrator A",
  originalNameArabic: "راوٍ تجريبي أ",
  transmissionTerm: "حدثنا",
  resolutionStatus: "resolved",
  narrator: "fixture-narrator-a",
};
const mentionB: FixtureMention = {
  originalName: "[FIXTURE] Narrator B",
  originalNameArabic: "راوٍ تجريبي ب",
  transmissionTerm: "أخبرنا",
  resolutionStatus: "resolved",
  narrator: "fixture-narrator-b",
};
const mentionC: FixtureMention = {
  originalName: "[FIXTURE] Narrator C",
  originalNameArabic: "راوٍ تجريبي ج",
  transmissionTerm: "عن",
  resolutionStatus: "resolved",
  narrator: "fixture-narrator-c",
};

export const FIXTURE_CHAINS: FixtureChain[] = [
  {
    sourceHadithId: "fixture-hadith-1",
    sourceChainId: "chain-1",
    originalChainText: "حدثنا راوٍ تجريبي أ أخبرنا راوٍ تجريبي ب عن راوٍ تجريبي ج",
    mentions: [mentionA, mentionB, mentionC],
  },
  {
    // A second chain for the same hadith, with an ambiguous homonym in the middle.
    sourceHadithId: "fixture-hadith-1",
    sourceChainId: "chain-2",
    originalChainText: "حدثنا راوٍ تجريبي أ عن اسم مشترك عن راوٍ تجريبي ج",
    mentions: [
      mentionA,
      {
        originalName: "[FIXTURE] Shared Name",
        originalNameArabic: "اسم مشترك",
        transmissionTerm: "عن",
        resolutionStatus: "ambiguous",
        candidates: [
          {
            narrator: "fixture-narrator-homonym-1",
            matchingScore: 0.5,
            matchingReasons: ["exact_normalized_name"],
          },
          {
            narrator: "fixture-narrator-homonym-2",
            matchingScore: 0.5,
            matchingReasons: ["exact_normalized_name"],
          },
        ],
      },
      mentionC,
    ],
  },
  {
    sourceHadithId: "fixture-hadith-2",
    sourceChainId: "chain-1",
    originalChainText: "أخبرنا راوٍ تجريبي ب عن راوٍ تجريبي ج عن رجل",
    mentions: [
      mentionB,
      mentionC,
      {
        originalName: "[FIXTURE] an unnamed man",
        originalNameArabic: "رجل",
        transmissionTerm: "عن",
        resolutionStatus: "unresolved",
      },
    ],
  },
];
