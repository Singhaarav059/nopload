// E-invoices from the Invoice Generator's form: the XML a machine reads.
//   UBL 2.1 as Peppol BIS Billing 3.0 (what Peppol networks, and most public
//   buyers in the EU, accept), and Cross Industry Invoice at the EN 16931
//   profile, which is the XML inside a Factur-X (French) or ZUGFeRD (German)
//   PDF. Both carry the same numbers, worked out once here so they agree.
import { km } from "../msg";

export type Party = { name: string; addr: string; country: string; tax?: string; email?: string };
export type EInv = {
  num: string; date: string; due?: string; cur: string; buyerRef?: string; note?: string;
  seller: Party; buyer: Party; unit: string; // UN/ECE unit code of the quantities: C62 (pieces), HUR (hours)
  // `gross`: the prices on the lines already include the tax.
  lines: { name: string; code?: string; qty: number; price: number }[];
  gross: boolean; rate: number; discount: number; shipping: number; round: boolean; prepaid: number;
  iban?: string; pay?: string;
};

const f2 = (n: number) => (Math.abs(n) < 0.005 ? 0 : n).toFixed(2);
const f4 = (n: number) => String(+n.toFixed(4));
const x = (s: unknown) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ymd = (iso: string) => iso.replace(/-/g, "");

// The figures every e-invoice rule checks against each other: line nets add to
// the line total, the allowance comes off it, tax is the rate on what's left,
// the charge (shipping) is outside the tax, rounding and payments adjust the payable.
export function einvTotals(e: EInv) {
  const k = e.rate / 100;
  const units = e.cur === "JPY" ? 1 : 100;
  const round = (n: number) => {
    const magnitude = Math.abs(n) * units;
    return Math.sign(n) * Math.round(magnitude + Math.min(1e-7, Number.EPSILON * magnitude)) / units;
  };
  const lines = e.lines.map((l) => {
    const gross = l.qty * l.price, net = round(e.gross ? gross / (1 + k) : gross);
    return { ...l, net, unitNet: e.gross ? l.price / (1 + k) : l.price };
  });
  const lineExt = round(lines.reduce((s, l) => s + l.net, 0));
  const allowance = Math.min(lineExt, round(e.gross ? e.discount / (1 + k) : e.discount));
  const taxable = round(lineExt - allowance);
  const tax = round(taxable * k), charge = round(e.shipping);
  const total = round(taxable + tax + charge);
  const rounding = e.round ? round(Math.round(total) - total) : 0;
  const prepaid = round(e.prepaid);
  return { lines, lineExt, allowance, taxable, tax, charge, total: round(total), rounding, prepaid, payable: round(total + rounding - prepaid) };
}

// What the sender still has to add, in words (an e-invoice without these is refused by the buyer's system).
export function einvProblems(e: EInv): string[] {
  const p: string[] = [];
  if (!e.num.trim()) p.push(km("the invoice number"));
  if (!e.date) p.push(km("the invoice date"));
  if (!e.lines.length) p.push(km("at least one item"));
  if (!e.seller.email) p.push(km("your email address (put it in your address block)"));
  if (!e.buyer.email) p.push(km("the customer's email address (put it in their address block)"));
  if (!e.seller.tax && e.rate > 0) p.push(km("your tax number (write it in your address block, like VAT DE123456789 or GSTIN 29ABCDE1234F1Z5)"));
  return p;
}
export const einvFatal = (e: EInv) => {
  if (!/^[A-Z]{2}$/.test(e.seller.country) || !/^[A-Z]{2}$/.test(e.buyer.country)) return km("Country codes are two letters, like DE, FR or IN.");
  if (!/^[A-Z]{3}$/.test(e.cur)) return km("The e-invoice needs a three-letter currency code, like EUR or INR. Pick one from the list.");
  if (!e.lines.length) return km("Add at least one item.");
  return null;
};

// Pulls a tax number, an email and the street lines out of an address block.
const TAXRE = /\b(?:GSTIN|GST(?:\s*(?:No|Number)\.?)?|VAT(?:\s*(?:ID|No|Number|Reg(?:istration)?(?:\s*No)?)\.?)?|USt-?IdNr\.?|TVA|TIN|ABN)\s*[:#.]?\s*([A-Z0-9][A-Z0-9 .-]{3,22}[A-Z0-9])/i;
const MAILRE = /[^\s@<>,;:()]+@[^\s@<>,;()]+\.[A-Za-z]{2,}/;
export function partyOf(name: string, block: string, country: string): Party {
  const tax = block.match(TAXRE)?.[1]?.replace(/[ .-]+$/, "").replace(/\s+/g, "");
  const email = block.match(MAILRE)?.[0];
  const addr = block.split(/\r?\n/).map((l) => l.replace(TAXRE, "").replace(MAILRE, "").replace(/\b(?:email|e-mail|mail|tel|phone)\b\s*:?/gi, "").replace(/(^[\s·|,;-]+|[\s·|,;-]+$)/g, "").replace(/\s*[·|]\s*[·|\s]*/g, ", ").trim()).filter(Boolean).join(", ");
  return { name, addr, country, tax, email };
}

// ── UBL 2.1, Peppol BIS Billing 3.0
export function ublInvoice(e: EInv, t = einvTotals(e)): string {
  const cur = e.cur, a = (n: number) => `<cbc:#X currencyID="${cur}">${f2(n)}</cbc:#X>`;
  const amt = (tag: string, n: number) => a(n).replace(/#X/g, tag);
  const cat = (id: string, pct: number) => `<cac:TaxCategory><cbc:ID>${id}</cbc:ID><cbc:Percent>${f2(pct)}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>`;
  const S = e.rate > 0 ? "S" : "Z";
  const party = (p: Party) => `<cac:Party><cbc:EndpointID schemeID="EM">${x(p.email ?? "")}</cbc:EndpointID><cac:PartyName><cbc:Name>${x(p.name)}</cbc:Name></cac:PartyName><cac:PostalAddress>${p.addr ? `<cbc:StreetName>${x(p.addr)}</cbc:StreetName>` : ""}<cac:Country><cbc:IdentificationCode>${p.country}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>${p.tax ? `<cac:PartyTaxScheme><cbc:CompanyID>${x(p.tax)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ""}<cac:PartyLegalEntity><cbc:RegistrationName>${x(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party>`;
  const subtotals = `<cac:TaxSubtotal>${amt("TaxableAmount", t.taxable)}${amt("TaxAmount", t.tax)}${cat(S, e.rate)}</cac:TaxSubtotal>${t.charge > 0 ? `<cac:TaxSubtotal>${amt("TaxableAmount", t.charge)}${amt("TaxAmount", 0)}${cat("Z", 0)}</cac:TaxSubtotal>` : ""}`;
  const lines = t.lines.map((l, i) => `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="${e.unit}">${f4(l.qty)}</cbc:InvoicedQuantity>${amt("LineExtensionAmount", l.net)}<cac:Item><cbc:Name>${x(l.name)}</cbc:Name>${l.code ? `<cac:SellersItemIdentification><cbc:ID>${x(l.code)}</cbc:ID></cac:SellersItemIdentification>` : ""}<cac:ClassifiedTaxCategory><cbc:ID>${S}</cbc:ID><cbc:Percent>${f2(e.rate)}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="${cur}">${f4(l.unitNet)}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
<cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
<cbc:ID>${x(e.num)}</cbc:ID>
<cbc:IssueDate>${e.date}</cbc:IssueDate>${e.due ? `\n<cbc:DueDate>${e.due}</cbc:DueDate>` : ""}
<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>${e.note ? `\n<cbc:Note>${x(e.note)}</cbc:Note>` : ""}
<cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>
<cbc:BuyerReference>${x(e.buyerRef || e.num)}</cbc:BuyerReference>
<cac:AccountingSupplierParty>${party(e.seller)}</cac:AccountingSupplierParty>
<cac:AccountingCustomerParty>${party(e.buyer)}</cac:AccountingCustomerParty>${e.iban ? `\n<cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cbc:PaymentID>${x(e.num)}</cbc:PaymentID><cac:PayeeFinancialAccount><cbc:ID>${x(e.iban)}</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>` : ""}${e.pay ? `\n<cac:PaymentTerms><cbc:Note>${x(e.pay)}</cbc:Note></cac:PaymentTerms>` : ""}${t.allowance > 0 ? `\n<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:AllowanceChargeReason>Discount</cbc:AllowanceChargeReason>${amt("Amount", t.allowance)}${cat(S, e.rate)}</cac:AllowanceCharge>` : ""}${t.charge > 0 ? `\n<cac:AllowanceCharge><cbc:ChargeIndicator>true</cbc:ChargeIndicator><cbc:AllowanceChargeReason>Shipping</cbc:AllowanceChargeReason>${amt("Amount", t.charge)}${cat("Z", 0)}</cac:AllowanceCharge>` : ""}
<cac:TaxTotal>${amt("TaxAmount", t.tax)}${subtotals}</cac:TaxTotal>
<cac:LegalMonetaryTotal>${amt("LineExtensionAmount", t.lineExt)}${amt("TaxExclusiveAmount", t.taxable + t.charge)}${amt("TaxInclusiveAmount", t.total)}${t.allowance > 0 ? amt("AllowanceTotalAmount", t.allowance) : ""}${t.charge > 0 ? amt("ChargeTotalAmount", t.charge) : ""}${t.prepaid > 0 ? amt("PrepaidAmount", t.prepaid) : ""}${t.rounding ? amt("PayableRoundingAmount", t.rounding) : ""}${amt("PayableAmount", t.payable)}</cac:LegalMonetaryTotal>
${lines}
</Invoice>
`;
}

// ── Cross Industry Invoice (UN/CEFACT), the Factur-X / ZUGFeRD EN 16931 profile
export function facturxXml(e: EInv, t = einvTotals(e)): string {
  const cur = e.cur;
  const S = e.rate > 0 ? "S" : "Z";
  const tax = (cat: string, pct: number) => `<ram:CategoryCode>${cat}</ram:CategoryCode><ram:RateApplicablePercent>${f2(pct)}</ram:RateApplicablePercent>`;
  const party = (p: Party) => `<ram:Name>${x(p.name)}</ram:Name><ram:PostalTradeAddress>${p.addr ? `<ram:LineOne>${x(p.addr)}</ram:LineOne>` : ""}<ram:CountryID>${p.country}</ram:CountryID></ram:PostalTradeAddress>${p.email ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${x(p.email)}</ram:URIID></ram:URIUniversalCommunication>` : ""}${p.tax ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${x(p.tax)}</ram:ID></ram:SpecifiedTaxRegistration>` : ""}`;
  const lines = t.lines.map((l, i) => `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument><ram:SpecifiedTradeProduct>${l.code ? `<ram:SellerAssignedID>${x(l.code)}</ram:SellerAssignedID>` : ""}<ram:Name>${x(l.name)}</ram:Name></ram:SpecifiedTradeProduct><ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${f4(l.unitNet)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${e.unit}">${f4(l.qty)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery><ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode>${tax(S, e.rate)}</ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${f2(l.net)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`).join("\n");
  const breakdown = (basis: number, amount: number, cat: string, pct: number) => `<ram:ApplicableTradeTax><ram:CalculatedAmount>${f2(amount)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>${f2(basis)}</ram:BasisAmount>${tax(cat, pct)}</ram:ApplicableTradeTax>`;
  const ac = (charge: boolean, amount: number, reason: string, cat: string, pct: number) => `<ram:SpecifiedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>${charge}</udt:Indicator></ram:ChargeIndicator><ram:ActualAmount>${f2(amount)}</ram:ActualAmount><ram:Reason>${reason}</ram:Reason><ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode>${tax(cat, pct)}</ram:CategoryTradeTax></ram:SpecifiedTradeAllowanceCharge>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>${x(e.num)}</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">${ymd(e.date)}</udt:DateTimeString></ram:IssueDateTime>${e.note ? `<ram:IncludedNote><ram:Content>${x(e.note)}</ram:Content></ram:IncludedNote>` : ""}</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${lines}
<ram:ApplicableHeaderTradeAgreement><ram:BuyerReference>${x(e.buyerRef || e.num)}</ram:BuyerReference><ram:SellerTradeParty>${party(e.seller)}</ram:SellerTradeParty><ram:BuyerTradeParty>${party(e.buyer)}</ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeDelivery/>
<ram:ApplicableHeaderTradeSettlement><ram:PaymentReference>${x(e.num)}</ram:PaymentReference><ram:InvoiceCurrencyCode>${cur}</ram:InvoiceCurrencyCode>${e.iban ? `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>30</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${x(e.iban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>` : ""}${breakdown(t.taxable, t.tax, S, e.rate)}${t.charge > 0 ? breakdown(t.charge, 0, "Z", 0) : ""}${t.allowance > 0 ? ac(false, t.allowance, "Discount", S, e.rate) : ""}${t.charge > 0 ? ac(true, t.charge, "Shipping", "Z", 0) : ""}<ram:SpecifiedTradePaymentTerms>${e.pay ? `<ram:Description>${x(e.pay)}</ram:Description>` : ""}${e.due ? `<ram:DueDateDateTime><udt:DateTimeString format="102">${ymd(e.due)}</udt:DateTimeString></ram:DueDateDateTime>` : ""}</ram:SpecifiedTradePaymentTerms><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${f2(t.lineExt)}</ram:LineTotalAmount>${t.charge > 0 ? `<ram:ChargeTotalAmount>${f2(t.charge)}</ram:ChargeTotalAmount>` : ""}${t.allowance > 0 ? `<ram:AllowanceTotalAmount>${f2(t.allowance)}</ram:AllowanceTotalAmount>` : ""}<ram:TaxBasisTotalAmount>${f2(t.taxable + t.charge)}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="${cur}">${f2(t.tax)}</ram:TaxTotalAmount>${t.rounding ? `<ram:RoundingAmount>${f2(t.rounding)}</ram:RoundingAmount>` : ""}<ram:GrandTotalAmount>${f2(t.total)}</ram:GrandTotalAmount>${t.prepaid > 0 ? `<ram:TotalPrepaidAmount>${f2(t.prepaid)}</ram:TotalPrepaidAmount>` : ""}<ram:DuePayableAmount>${f2(t.payable)}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}

// ── Factur-X / ZUGFeRD: the XML inside a PDF/A-3
// `pdf`: a PDF/A-3 file (the Invoice Generator's page, converted). The XML is
// attached as factur-x.xml with the relationship "Alternative" and listed as an
// associated file, and the XMP says so with the Factur-X extension schema.
export async function embedFacturX(pdf: Uint8Array, xml: string): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFRawStream, AFRelationship, decodePDFRawStream } = await import("pdf-lib");
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const now = new Date();
  await doc.attach(new TextEncoder().encode(xml), "factur-x.xml", { mimeType: "text/xml", description: "Factur-X Invoice", creationDate: now, modificationDate: now, afRelationship: AFRelationship.Alternative });
  const ctx = doc.context;
  const old = ctx.lookup(doc.catalog.get(PDFName.of("Metadata")));
  let xmp = old instanceof PDFRawStream ? new TextDecoder().decode(decodePDFRawStream(old).decode()) : "";
  if (!xmp.includes("</rdf:RDF>")) throw new Error(km("The PDF/A metadata is missing, so the invoice XML can't be declared."));
  const prop = (n: string, d: string) => `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${n}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${d}</pdfaProperty:description></rdf:li>`;
  const add = `  <rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
   <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${prop("DocumentFileName", "name of the embedded XML invoice file")}${prop("DocumentType", "INVOICE")}${prop("Version", "The actual version of the Factur-X XML schema")}${prop("ConformanceLevel", "The conformance level of the embedded Factur-X data")}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
   <fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
  </rdf:Description>
`;
  xmp = xmp.replace("</rdf:RDF>", add + " </rdf:RDF>");
  doc.catalog.set(PDFName.of("Metadata"), ctx.register(ctx.stream(new TextEncoder().encode(xmp), { Type: "Metadata", Subtype: "XML" })));
  return doc.save({ useObjectStreams: false });
}
