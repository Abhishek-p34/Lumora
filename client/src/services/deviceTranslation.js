export async function translateOnDevice(text, source, target) {
  const api = globalThis.Translator;
  if (!api || !text?.trim()) return null;
  // Of Lumora's three languages, only English uses Latin script.
  // Hindi and Marathi share Devanagari, so leave ambiguous input to the provider.
  const from = source === "auto" && /[a-z]/i.test(text) && /^[\x20-\x7E\s]+$/.test(text)
    ? "en" : source;
  if (from === "auto" || from === target || target === "auto") return null;
  const options = { sourceLanguage: from, targetLanguage: target };
  let translator;
  try {
    if (await api.availability(options) === "unavailable") return null;
    translator = await api.create(options);
    const translatedText = (await translator.translate(text.trim())).trim();
    if (!translatedText) return null;
    return { translatedText, sourceLanguage: from, targetLanguage: target,
      provider: "device", detectedSourceLanguage: source === "auto" };
  } catch {
    return null;
  } finally {
    translator?.destroy?.();
  }
}
