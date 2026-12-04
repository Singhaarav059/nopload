// Personal details kept back from the server AI (src/lib/ai/scrub.ts): each
// kind is found, checked numbers aren't confused with amounts or references,
// the same value gets the same placeholder everywhere, and the reply gets the
// real values back, even when the AI changed a placeholder's case.
//
//   node tests/scrub.mjs
import { Scrubber } from "../src/lib/ai/scrub.ts";

let failed = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e.message}`);
  }
};
const eq = (a, b, what) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
};
const one = (text) => new Scrubber().scrub(text);

test("emails, phones and IP addresses", () => {
  eq(one("Write to asha.rao+bills@example.co.in today."), "Write to [EMAIL_1] today.", "email");
  eq(one("Call +91 98765 43210 or 98765-43210."), "Call [PHONE_1] or [PHONE_2].", "Indian mobile, with and without +91");
  eq(one("Office: (415) 555-0132, fax 415-555-0199"), "Office: [PHONE_1], fax [PHONE_2]", "US numbers");
  eq(one("Tel. no: 022 2659 1234"), "Tel. no: [PHONE_1]", "a labelled landline");
  eq(one("+44 20 7946 0958"), "[PHONE_1]", "international");
  eq(one("Logged in from 192.168.1.20."), "Logged in from [IP_1].", "IPv4");
});

test("checked numbers: card (Luhn), IBAN (mod 97), Aadhaar (Verhoeff)", () => {
  eq(one("Card 4111 1111 1111 1111 ends 1111"), "Card [CARD_1] ends 1111", "a valid card");
  eq(one("Ref 4111 1111 1111 1112"), "Ref 4111 1111 1111 1112", "fails Luhn: kept");
  eq(one("IBAN GB82 WEST 1234 5698 7654 32."), "IBAN [IBAN_1].", "a valid IBAN");
  eq(one("GB82 WEST 1234 5698 7654 33"), "GB82 WEST 1234 5698 7654 33", "fails mod 97: kept");
  eq(one("Aadhaar 2341 2341 2346"), "Aadhaar [AADHAAR_1]", "a valid Aadhaar");
  eq(one("Order 2341 2341 2345"), "Order 2341 2341 2345", "fails Verhoeff: kept");
});

test("Indian and US identifiers", () => {
  eq(one("PAN: ABCPE1234F, IFSC HDFC0001234"), "PAN: [PAN_1], IFSC [IFSC_1]", "PAN and IFSC");
  eq(one("SSN 123-45-6789"), "SSN [SSN_1]", "SSN");
  eq(one("A/c No. 50100123456789 at the branch"), "A/c No. [ACCOUNT_1] at the branch", "a labelled account number");
  eq(one("Account number: XXXXXX6789"), "Account number: [ACCOUNT_1]", "a masked account number");
});

test("names a label or title marks, and birth dates", () => {
  eq(one("Name: Asha Rao Date: 2 May 2024"), "Name: [NAME_1] Date: 2 May 2024", "the next label ends the name");
  eq(one("Account Holder Name: RAHUL KUMAR"), "Account Holder Name: [NAME_1]", "capitals");
  eq(one("Dear Mrs. Priya Nair, thank you"), "Dear Mrs. [NAME_1], thank you", "a title");
  eq(one("Name: Not given"), "Name: Not given", "not a name");
  eq(one("Customer Name: Asha Rao You can write to us"), "Customer Name: [NAME_1] You can write to us", "lines joined: the next sentence isn't the name");
  eq(one("name: the owner"), "name: the owner", "lower case isn't a name");
  eq(one("Date of birth: 14/08/1990"), "Date of birth: [DOB_1]", "DOB");
  eq(one("DOB 3 March 1985"), "DOB [DOB_1]", "DOB in words");
});

test("amounts, dates and references are left alone", () => {
  const text = "Paid ₹1,23,456.00 on 12.05.2024 (UPI ref 412345678901). Balance 98,765.43. Version 1.000.000.000 and invoice 2024-0042.";
  eq(one(text), text, "nothing changed");
});

test("the same value gets the same placeholder, across fields", () => {
  const s = new Scrubber();
  const [sources, question] = s.scrubAll(["p. 1 Customer Name: Asha Rao, asha@example.com\np. 2 Asha Rao paid asha@example.com", "What did Asha Rao pay?"]);
  eq(sources, "p. 1 Customer Name: [NAME_1], [EMAIL_1]\np. 2 [NAME_1] paid [EMAIL_1]", "sources");
  eq(question, "What did [NAME_1] pay?", "the question");
  eq(s.counts(), { EMAIL: 1, NAME: 1 }, "counts");
  eq(s.total, 2, "total");
});

test("restores the reply, whatever the AI did to the brackets or case", () => {
  const s = new Scrubber();
  s.scrubAll(["Name: Asha Rao, phone 98765 43210"]);
  eq(s.restore("[NAME_1] can be reached on [PHONE_1]."), "Asha Rao can be reached on 98765 43210.", "as sent");
  eq(s.restore("name_1 (Phone_1)"), "Asha Rao (98765 43210)", "case and brackets changed");
  eq(s.restore("[NAME_7] and [CARD_1]"), "[NAME_7] and [CARD_1]", "placeholders it didn't make");
  eq(s.restorePartial("Call [NAME_1] on [PHO"), "Call Asha Rao on ", "a placeholder still arriving waits");
});

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
