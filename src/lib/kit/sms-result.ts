import { analyzeSms } from "./lib/sms";
import { km } from "./msg";
import { fmt, type Out } from "./types";

export function smsResult(text: string): Out {
  const sms = analyzeSms(text);
  const info = [
    km("Standard SMS estimate. Carrier-specific limits may differ."),
    ...(sms.nonGsm.length ? [km("Examples of characters that switch this message to Unicode: {chars}", {
      chars: sms.nonGsm.map((ch) => JSON.stringify(ch) + " (U+" + ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0") + ")").join(", "),
    })] : []),
  ];
  return {
    stats: [
      [km("SMS encoding"), sms.encoding === "Unicode" ? "Unicode (UTF-16)" : "GSM-7"],
      [km("SMS segments"), fmt(sms.segments)],
      [sms.encoding === "Unicode" ? km("UTF-16 units used") : km("GSM-7 units used"), fmt(sms.units)],
      [km("Units per segment"), fmt(sms.capacity)],
      [km("Units left in the current segment"), fmt(sms.remaining)],
    ],
    note: info.join(" "),
  };
}
