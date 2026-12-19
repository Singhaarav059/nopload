// Work out the normal UI path to a declared option. Set each ancestor before
// its child; overriding a hidden value alone is not evidence it works.
export const choiceValue = (entry) => Array.isArray(entry) ? entry[0] : entry;

function canChoose(o, v) {
  if (o.type === "select") return o.choices.map(choiceValue).includes(v) || (o.custom && v === o.custom.default);
  if (o.type === "toggle") return typeof v === "boolean";
  return typeof v === typeof o.default;
}

export function revealOption(tool, key) {
  const byKey = new Map((tool.opts ?? []).map((o) => [o.key, o]));
  function steps(id, visiting) {
    const option = byKey.get(id);
    if (!option || visiting.has(id)) return null;
    if (!option.when) return [];
    const parent = byKey.get(option.when.key);
    if (!parent) return null;
    const earlier = steps(parent.key, new Set([...visiting, id]));
    if (!earlier) return null;
    const permissible = option.when.is.filter((v) => canChoose(parent, v));
    if (!permissible.length) return null;
    const value = permissible.includes(parent.default) ? parent.default : permissible[0];
    return [...earlier, [parent.key, value]];
  }
  return steps(key, new Set());
}

// A witness for a finite choice or editable field, not a validator for every
// possible value or combination. Keep byte/time/memory budgets at normal scale.
export function optionWitnesses(o) {
  switch (o.type) {
    case "select": {
      const choices = o.choices.map(choiceValue).map((value) => ({ value }));
      if (o.custom) {
        const n = Number(o.custom.default);
        const step = typeof o.custom.step === "number" ? o.custom.step : 1;
        // Exercise a typed value, not only the Custom label. Text custom values
        // often have a grammar (e.g. WxH); keep the declared valid example.
        const v = o.custom.kind === "number" && Number.isFinite(n)
          ? (n + step <= o.custom.max ? n + step : Math.max(o.custom.min, n - step))
          : o.custom.default;
        choices.push({ value: String(v), custom: true });
      }
      return choices;
    }
    case "toggle": return [false, true].map((value) => ({ value }));
    case "range":
    case "number": {
      const step = o.step || 1;
      const value = [o.default + step, o.default - step, o.min, o.max].find((n) =>
        Number.isFinite(n) && n !== o.default && (o.min === undefined || n >= o.min) && (o.max === undefined || n <= o.max));
      return Number.isFinite(value) ? [{ value: Number(value.toPrecision(12)) }] : [];
    }
    case "date": return [{ value: "2027-02-10" }];
    case "datetime": return [{ value: "2027-02-10T12:30" }];
    case "color": return [{ value: "#2871bc" }];
    case "image": return [{ image: "tiny.png" }];
    case "text":
    case "textarea": return [{ value: o.secret ? "qa-example-only-473" : "AllKit test" }];
    default: return [];
  }
}

export function optionPlan(kit) {
  return kit.map((tool) => ({
    slug: tool.slug,
    family: tool.family,
    scope: tool.custom ? "dedicated-ui" : tool.under ? "pair-or-alias" : "base-ui",
    ...(tool.under ? { base: tool.under } : {}),
    fields: (tool.opts ?? []).map((o) => ({
      key: o.key, type: o.type, reveal: revealOption(tool, o.key),
      ...(o.type === "select" && !o.custom && !o.choices.map(choiceValue).includes(o.default) ? { missingDefault: o.default } : {}),
      witnesses: optionWitnesses(o),
    })),
  }));
}
