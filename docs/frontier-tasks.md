# Tasks for a frontier model (chat, no API key needed)

These are one-time jobs where a strong chat model does better than a script. Paste each prompt into the
model, then send the output back to Kiro (or commit it to the file named in the task).

---

## Task 1: Gujarati UI strings (done)

**Output file:** `frontend/src/locales/gu/translation.json`

**Prompt** (paste this, then paste the whole contents of `frontend/src/locales/en/translation.json` under it):

> Translate the JSON below from English into Gujarati for a mobile app that helps people rescue birds
> injured by kite string (manja) during Uttarayan in Gujarat. Users are ordinary people, often stressed,
> reading on a phone outdoors.
>
> Rules:
> - Keep every key exactly as it is. Translate only the values.
> - Keep `{{name}}`, `{{count}}`, `{{number}}` and `{{time}}` placeholders unchanged.
> - Keep phone numbers, "PatangGuard", "WhatsApp" and "Google Maps" as they are.
> - Use simple, everyday Gujarati that people speak, not formal or Sanskritised words. "Manja" can stay as "માંજો".
> - Keys ending in `_one` and `_other` are singular and plural forms.
> - Return only valid JSON, nothing else.

---

## Task 2: Gujarati Do's / Don'ts and checklist (done)

**Output:** replace `"gu": null` in `data/content/dos_donts.json` and in each question of `contracts/checklist.json`.

**Prompt** (then paste both files):

> Translate the English text in these two JSON files into Gujarati. They are first-aid instructions for an
> injured bird and yes/no questions a stressed member of the public answers about the bird.
>
> Rules:
> - Keep the meaning exact. These are safety instructions; do not soften or add anything.
> - Simple, everyday spoken Gujarati.
> - For `dos_donts.json`: fill `"gu"` with an object shaped exactly like `"en"` (`do` and `dont` arrays, same order).
> - For `checklist.json`: fill each question's `"gu"` with the translated question. Change nothing else.
> - Return both files as valid JSON, nothing else.

If the official Karuna Abhiyan site has its own Gujarati version of the Do's and Don'ts, use that text instead.

---

## Task 3: English centre names

822 Gujarati centre names are split into 4 files: `data/translit/part-1.json` to `part-4.json`
(about 205 names each). Run one chat per part.

**Prompt** (paste this, then the whole contents of one part file):

> Below is a JSON array of names of bird care centres, offices and NGOs in Gujarat, written in Gujarati.
> Transliterate each one into simple English (Latin script), the way a Gujarati speaker would write it on a
> signboard. Example: "જીવન વાડી ચાર રસ્તા નિકોલ ગામ રોડ નિકોલ" -> "Jivan Vadi Char Rasta, Nikol Gam Road, Nikol".
>
> Rules:
> - Transliterate, don't translate. Exceptions: write "Hospital", "Office", "Range Forest Office",
>   "Veterinary Dispensary", "Trust", "Nursery", "School" and "Road" in English when the Gujarati is that word.
> - Keep words that are already in English, and keep numbers.
> - Use the usual English spelling for well-known places (Ahmedabad, Vadodara, Rajkot, Bhuj, Surat).
> - Return ONLY a JSON object. Each key must be the Gujarati name copied exactly, character for character,
>   and each value its English form. Include every name. No comments.

**Save each reply** as `data/translit/out-1.json` … `out-4.json` (matching the part number), then run:

```powershell
uv run scripts/merge_translit.py
```

It checks every reply (unknown or changed keys, Gujarati letters left in the English, missing names), merges the
good ones into `data/name_translit.json` and refreshes `data/centres.geojson`. If names are missing, it writes
`data/translit/missing.json`; send that file to the model with the same prompt and save the reply as `out-5.json`.

You can also paste the replies to Kiro instead, and Kiro will merge them.

`scripts/transliterate_names.py` (Gemini) remains as a fallback.

---

## Task 4: Review the new Gujarati UI strings

Kiro added the `map`, `found`, `auth`, `lang`, `whatsapp` and `common` sections of
`frontend/src/locales/gu/translation.json` (the earlier sections are from Task 1).

**Prompt** (then paste those sections from both the English and the Gujarati file):

> These Gujarati strings are for a bird-rescue app used by ordinary people in Gujarat. Compare them with the
> English. List only strings that are wrong, unnatural or too formal, as JSON `{"<key path>": "<better Gujarati>"}`.
> Keep `{{placeholders}}` unchanged. Return `{}` if all are fine.

---

## Task 5: Review the Gujarati strings for the app screens

Kiro added these sections to `frontend/src/locales/gu/translation.json`: `report` (new keys), `case` (new keys),
`statusPage`, `vol`, `rescue`, `clinic`, `admin`, `roles`, `profile`, `nav`, `home.myReports`.
Use the Task 4 prompt with those sections from both files.
