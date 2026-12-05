// The named studio voices: Deepgram's Aura-2 on Workers AI, each with its
// accent, whether it sounds female or male, and its age, as Deepgram's
// catalogue gives them (developers.deepgram.com/docs/tts-models), limited
// to the speakers Workers AI accepts (the `speaker` enum of
// @cf/deepgram/aura-2-en and @cf/deepgram/aura-2-es). Shared by the server
// (functions/api/ai.ts) and Text to Speech; pure data.

export type StudioVoice = { id: string; lang: "en" | "es"; region: string; gender: "f" | "m"; age: "young" | "adult" | "mature"; style: string };

const v = (id: string, lang: "en" | "es", region: string, gender: "f" | "m", age: StudioVoice["age"], style: string): StudioVoice => ({ id, lang, region, gender, age, style });

export const STUDIO_VOICES: StudioVoice[] = [
  // English, United States
  v("luna", "en", "US", "f", "young", "Friendly, natural"),
  v("asteria", "en", "US", "f", "adult", "Clear, confident"),
  v("athena", "en", "US", "f", "mature", "Calm, professional"),
  v("aurora", "en", "US", "f", "adult", "Cheerful, expressive"),
  v("callista", "en", "US", "f", "adult", "Clear, smooth"),
  v("cora", "en", "US", "f", "adult", "Smooth, melodic"),
  v("cordelia", "en", "US", "f", "young", "Warm, polite"),
  v("delia", "en", "US", "f", "young", "Casual, breathy"),
  v("electra", "en", "US", "f", "adult", "Professional, engaging"),
  v("harmonia", "en", "US", "f", "adult", "Empathetic, calm"),
  v("helena", "en", "US", "f", "adult", "Caring, raspy"),
  v("hera", "en", "US", "f", "adult", "Smooth, warm"),
  v("iris", "en", "US", "f", "young", "Cheerful, positive"),
  v("janus", "en", "US", "f", "adult", "Southern, smooth"),
  v("juno", "en", "US", "f", "adult", "Natural, melodic"),
  v("minerva", "en", "US", "f", "adult", "Positive, friendly"),
  v("ophelia", "en", "US", "f", "adult", "Expressive, cheerful"),
  v("phoebe", "en", "US", "f", "adult", "Energetic, warm"),
  v("thalia", "en", "US", "f", "adult", "Clear, energetic"),
  v("vesta", "en", "US", "f", "adult", "Natural, patient"),
  v("andromeda", "en", "US", "f", "adult", "Casual, expressive"),
  v("apollo", "en", "US", "m", "adult", "Confident, casual"),
  v("arcas", "en", "US", "m", "adult", "Natural, smooth"),
  v("aries", "en", "US", "m", "adult", "Warm, energetic"),
  v("atlas", "en", "US", "m", "mature", "Enthusiastic, friendly"),
  v("hermes", "en", "US", "m", "adult", "Expressive, professional"),
  v("jupiter", "en", "US", "m", "adult", "Knowledgeable, deep"),
  v("mars", "en", "US", "m", "adult", "Patient, deep"),
  v("neptune", "en", "US", "m", "adult", "Professional, polite"),
  v("odysseus", "en", "US", "m", "adult", "Calm, smooth"),
  v("orion", "en", "US", "m", "adult", "Calm, polite"),
  v("orpheus", "en", "US", "m", "adult", "Clear, trustworthy"),
  v("pluto", "en", "US", "m", "adult", "Calm, deep"),
  v("saturn", "en", "US", "m", "adult", "Confident, deep"),
  v("zeus", "en", "US", "m", "adult", "Deep, trustworthy"),
  // English, elsewhere
  v("pandora", "en", "GB", "f", "adult", "Calm, melodic"),
  v("draco", "en", "GB", "m", "adult", "Warm, deep"),
  v("theia", "en", "AU", "f", "adult", "Expressive, sincere"),
  v("hyperion", "en", "AU", "m", "adult", "Caring, warm"),
  v("amalthea", "en", "PH", "f", "young", "Engaging, cheerful"),
  // Spanish
  v("carina", "es", "ES", "f", "adult", "Professional, energetic"),
  v("diana", "es", "ES", "f", "adult", "Confident, expressive"),
  v("nestor", "es", "ES", "m", "adult", "Calm, clear"),
  v("alvaro", "es", "ES", "m", "adult", "Calm, knowledgeable"),
  v("estrella", "es", "MX", "f", "mature", "Natural, calm"),
  v("sirio", "es", "MX", "m", "adult", "Calm, deep"),
  v("javier", "es", "MX", "m", "adult", "Friendly, calm"),
  v("celeste", "es", "CO", "f", "young", "Clear, energetic"),
  v("selena", "es", "419", "f", "young", "Friendly, calm"),
  v("aquila", "es", "419", "m", "adult", "Expressive, confident"),
];

export const STUDIO_VOICE_MODEL = { en: "@cf/deepgram/aura-2-en", es: "@cf/deepgram/aura-2-es" } as const;

export const studioVoice = (id: unknown): StudioVoice | undefined => (typeof id === "string" ? STUDIO_VOICES.find((x) => x.id === id) : undefined);
export const studioVoicesFor = (lang: string) => STUDIO_VOICES.filter((x) => x.lang === lang.toLowerCase().split("-")[0]);
// A voice's name as shown: "luna" → "Luna", "alvaro" → "Álvaro".
const SHOWN: Record<string, string> = { alvaro: "Álvaro", nestor: "Néstor" };
export const voiceName = (x: StudioVoice) => SHOWN[x.id] ?? x.id.charAt(0).toUpperCase() + x.id.slice(1);
