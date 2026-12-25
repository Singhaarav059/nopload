// Standard SMS with the default GSM 03.38 tables and concatenation header.
// https://www.twilio.com/docs/glossary/what-sms-character-limit
const basic = new Set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà");
const extended = new Set("\f^{}\\[~]|€");

export type SmsInfo = {
  encoding: "GSM-7" | "Unicode";
  units: number;
  segments: number;
  capacity: number;
  remaining: number;
  nonGsm: string[];
};

export function analyzeSms(text: string): SmsInfo {
  let gsmUnits = 0;
  const outside = new Set<string>();
  for (const ch of text) {
    if (basic.has(ch)) gsmUnits++;
    else if (extended.has(ch)) gsmUnits += 2;
    else if (outside.size < 8) outside.add(ch);
  }

  const unicode = outside.size > 0, encoding = unicode ? "Unicode" : "GSM-7";
  const units = unicode ? text.length : gsmUnits;
  const single = unicode ? 70 : 160;
  const nonGsm = [...outside];
  if (units <= single) return { encoding, units, segments: units ? 1 : 0, capacity: single, remaining: single - units, nonGsm };

  const capacity = unicode ? 67 : 153;
  let segments = 1, used = 0;
  for (const ch of text) {
    // Keep the GSM extension escape and its following value, or a UTF-16
    // surrogate pair, together even when they fall at a segment boundary.
    const width = unicode ? ch.length : extended.has(ch) ? 2 : 1;
    if (used + width > capacity) { segments++; used = 0; }
    used += width;
  }
  return { encoding, units, segments, capacity, remaining: capacity - used, nonGsm };
}
