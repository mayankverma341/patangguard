# Tasks for a frontier model (chat, no API key needed)

These are one-time jobs where a strong chat model does better than a script. Paste each prompt into the
model, then send the output back to Kiro (or commit it to the file named in the task).

---

## Task 1: Gujarati UI strings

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

## Task 2: Gujarati Do's / Don'ts and checklist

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

## Task 3: Check the English centre names (after `transliterate_names.py` has run)

**Prompt** (then paste about 60 random lines from `data/name_translit.json`):

> Each line maps a Gujarati place or organization name in Gujarat to an English transliteration meant for a
> signboard. List only the lines where the English is wrong, misspelled or translates instead of
> transliterating, as JSON `{"<gujarati>": "<corrected english>"}`. Return `{}` if all are fine.

Kiro merges the corrections into `data/name_translit.json`.
